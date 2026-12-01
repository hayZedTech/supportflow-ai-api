import io  # Wraps raw PDF bytes in a file-like stream for pypdf.
import os  # Reads DATABASE_URL and checks if sample.pdf exists on disk.
import re  # Extracts clean alphanumeric keywords for PostgreSQL OR full-text search.
import psycopg2  # Connects Python to PostgreSQL / Supabase.
from dotenv import load_dotenv  # Loads GEMINI_API_KEY and DATABASE_URL from .env.
from google import genai  # Official Google Gen AI SDK.
from google.genai import types  # Configuration classes such as EmbedContentConfig.
from pypdf import PdfReader  # Extracts text from PDF pages.

load_dotenv()
client = genai.Client()  # Automatically uses GEMINI_API_KEY from the environment.
DB_URL = os.environ["DATABASE_URL"]
EMBED_MODEL = "gemini-embedding-001"
GEN_MODEL = "gemini-3.5-flash-lite"


def get_embedding(text: str, task_type: str = "RETRIEVAL_DOCUMENT") -> list[float]:
    cfg = types.EmbedContentConfig(output_dimensionality=768, task_type=task_type)  # Asymmetric retrieval mode.
    res = client.models.embed_content(model=EMBED_MODEL, contents=text, config=cfg)
    return res.embeddings[0].values


# Format a Python float list as "[0.1,0.2,...]" so psycopg2 can cast it with %s::vector.
def to_pgvector(vec: list[float]) -> str:
    return "[" + ",".join(str(x) for x in vec) + "]"


# Chunking breaks long text into smaller overlapping pieces so retrieval stays focused and
# overlap preserves context across chunk boundaries without cutting sentences abruptly.
def chunk_text(text: str, chunk_size: int = 500, overlap: int = 80) -> list[str]:
    clean = " ".join(text.split())  # Normalize extra whitespace and line breaks.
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
    with psycopg2.connect(DB_URL) as conn, conn.cursor() as cur:  # Commits or rolls back cleanly.
        cur.execute("DELETE FROM document_chunks WHERE filename = %s", (filename,))  # Prevent duplicate chunks on re-upload.
        for idx, chunk in enumerate(chunks):
            cur.execute(sql, (filename, idx, chunk, to_pgvector(get_embedding(chunk))))
    return {"filename": filename, "chunks_stored": len(chunks)}


def ask_pgvector_docs(question: str, top_k: int = 5) -> dict:
    q_vec_str = to_pgvector(get_embedding(question, task_type="RETRIEVAL_QUERY"))
    # Build a PostgreSQL OR tsquery (e.g. "address | portfolio") so matching ANY key term boosts relevance
    keywords = [w for w in re.findall(r"[a-zA-Z0-9]+", question.lower()) if len(w) > 2]
    or_tsquery = " | ".join(keywords) if keywords else "document"

    # Hybrid Search: pgvector semantic similarity + clean +0.20 boost when PostgreSQL full-text matches any keyword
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
    with psycopg2.connect(DB_URL) as conn, conn.cursor() as cur:
        cur.execute(sql, (q_vec_str, or_tsquery, top_k))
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