import math  # Built-in math module used to compute vector magnitudes (square roots).
from dotenv import load_dotenv  # Loads GEMINI_API_KEY from a local .env file.
from google import genai  # Official Google Gen AI SDK for embeddings and text generation.

load_dotenv()
client = genai.Client()  # Reads GEMINI_API_KEY from the environment automatically.

EMBED_MODEL = "gemini-embedding-001"
GEN_MODEL = "gemini-3.5-flash-lite"

# Sample company policy chunks (in production, these come from docs or a database)
KNOWLEDGE_BASE = [
    "Customers can request a full refund within 7 days of delivery if the item is unused.",
    "Standard delivery within Lagos takes 24 to 48 hours after order confirmation.",
    "Customer support is available Monday to Friday, 9:00 AM to 5:00 PM WAT.",
    "Electronics include a 1-year limited warranty covering manufacturing defects, excluding accidental damage.",
]


# Embeddings convert text into lists of numbers so semantically similar ideas sit close together.
def get_embedding(text: str) -> list[float]:
    response = client.models.embed_content(model=EMBED_MODEL, contents=text)
    return response.embeddings[0].values


# Cosine similarity measures the angle between two vectors (1.0 = same direction, 0.0 = unrelated).
def cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    return dot / (norm_a * norm_b) if norm_a and norm_b else 0.0


# Grounding ties the model's answer strictly to retrieved context instead of guessing from memory.
def answer_from_docs(question: str, top_k: int = 2) -> dict:
    q_vec = get_embedding(question)
    scored = [(cosine_similarity(q_vec, get_embedding(doc)), doc) for doc in KNOWLEDGE_BASE]
    scored.sort(key=lambda item: item[0], reverse=True)
    top_chunks = [doc for _, doc in scored[:top_k]]

    prompt = (
        "Answer ONLY using the provided context. If the answer is not in the context, "
        "say: I don't have that information in our company policies.\n\n"
        "Context:\n" + "\n".join(f"- {chunk}" for chunk in top_chunks) + f"\n\nQuestion: {question}"
    )
    response = client.models.generate_content(model=GEN_MODEL, contents=prompt)
    return {"question": question, "matched_sources": top_chunks, "answer": response.text}


if __name__ == "__main__":
    for test_q in [
        "How many days do I have to ask for a refund?",
        "Do you offer international shipping to Mars?",
    ]:
        out = answer_from_docs(test_q)
        print(f"Question: {out['question']}")
        print(f"Matched: {out['matched_sources']}")
        print(f"Answer: {out['answer']}\n" + "-" * 50)