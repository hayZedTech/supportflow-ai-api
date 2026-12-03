import io
import os
import re
import psycopg2
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pypdf import PdfReader

load_dotenv()
client = genai.Client()
DB_URL = os.environ["DATABASE_URL"]
EMBED_MODEL = "gemini-embedding-001"
GEN_MODEL = "gemini-3.5-flash-lite"


def get_embedding(text: str, task_type: str = "RETRIEVAL_DOCUMENT") -> list[float]:
    cfg = types.EmbedContentConfig(output_dimensionality=768, task_type=task_type)
    res = client.models.embed_content(model=EMBED_MODEL, contents=text, config=cfg)
    return res.embeddings[0].values


def to_pgvector(vec: list[float]) -> str:
    return "[" + ",".join(str(x) for x in vec) + "]"


def chunk_text(text: str, chunk_size: int = 500, overlap: int = 80) -> list[str]:
    clean = " ".join(text.split())
    chunks, start, step = [], 0, max(1, chunk_size - overlap)
    while start < len(clean):
        part = clean[start : start + chunk_size].strip()
        if part:
            chunks.append(part)
        start += step
    return chunks


def ingest_pdf(pdf_bytes: bytes, filename: str) -> dict:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    full_text = "\n".join(page.extract_text() or "" for page in reader.pages)
    chunks = chunk_text(full_text)
    sql = "INSERT INTO document_chunks (filename, chunk_index, content, embedding) VALUES (%s, %s, %s, %s::vector)"
    with psycopg2.connect(DB_URL) as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM document_chunks WHERE filename = %s", (filename,))
        for idx, chunk in enumerate(chunks):
            cur.execute(sql, (filename, idx, chunk, to_pgvector(get_embedding(chunk))))
    return {"filename": filename, "chunks_stored": len(chunks)}


def list_indexed_documents() -> list[dict]:
    sql = """
        SELECT filename, COUNT(*) AS chunk_count, MAX(created_at) AS updated_at, MIN(content) AS preview
        FROM document_chunks
        GROUP BY filename
        ORDER BY MAX(created_at) DESC
    """
    with psycopg2.connect(DB_URL) as conn, conn.cursor() as cur:
        cur.execute(sql)
        rows = cur.fetchall()
    return [
        {
            "filename": r[0],
            "chunk_count": int(r[1]),
            "updated_at": r[2].isoformat() if r[2] else None,
            "preview": (r[3] or "")[:160],
        }
        for r in rows
    ]


def delete_indexed_document(filename: str) -> int:
    with psycopg2.connect(DB_URL) as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM document_chunks WHERE filename = %s", (filename,))
        return cur.rowcount


def ask_pgvector_docs(question: str, top_k: int = 5, filename: str | None = None) -> dict:
    q_vec_str = to_pgvector(get_embedding(question, task_type="RETRIEVAL_QUERY"))
    keywords = [w for w in re.findall(r"[a-zA-Z0-9]+", question.lower()) if len(w) > 2]
    or_tsquery = " | ".join(keywords) if keywords else "document"

    if filename:
        sql = """
            SELECT
                filename,
                chunk_index,
                content,
                (1 - (embedding <=> %s::vector))
                + CASE
                    WHEN to_tsvector('english', content) @@ to_tsquery('english', %s) THEN 0.20
                    ELSE 0.0
                  END AS similarity
            FROM document_chunks
            WHERE filename = %s
            ORDER BY similarity DESC
            LIMIT %s
        """
        params = (q_vec_str, or_tsquery, filename, top_k)
    else:
        sql = """
            SELECT
                filename,
                chunk_index,
                content,
                (1 - (embedding <=> %s::vector))
                + CASE
                    WHEN to_tsvector('english', content) @@ to_tsquery('english', %s) THEN 0.20
                    ELSE 0.0
                  END AS similarity
            FROM document_chunks
            ORDER BY similarity DESC
            LIMIT %s
        """
        params = (q_vec_str, or_tsquery, top_k)

    with psycopg2.connect(DB_URL) as conn, conn.cursor() as cur:
        cur.execute(sql, params)
        rows = cur.fetchall()

    sources = [{"filename": r[0], "chunk_index": r[1], "content": r[2], "similarity": float(r[3])} for r in rows]
    ctx = "\n".join(f"- [{s['filename']} #{s['chunk_index']}] {s['content']}" for s in sources)
    prompt = (
        "You are a helpful document assistant. Answer using ONLY the provided context. "
        "Understand natural synonyms (for example, 'address' may refer to a location/city, email, or website/portfolio URL if present in the context), "
        "and never invent details that are not in the context. "
        "If the context truly does not contain the answer, say: I don't have that information in the uploaded documents.\n\n"
        f"Context:\n{ctx}\n\nQuestion: {question}"
    )
    ans = client.models.generate_content(model=GEN_MODEL, contents=prompt)
    return {"question": question, "matched_sources": sources, "answer": ans.text}


if __name__ == "__main__":
    if os.path.exists("sample.pdf"):
        with open("sample.pdf", "rb") as f:
            print("Ingested:", ingest_pdf(f.read(), "sample.pdf"))
        print(ask_pgvector_docs("What is the main topic of this document?"))
    else:
        print("Place a sample.pdf file in this folder to test ingestion and Q&A.")
