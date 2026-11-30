from dotenv import load_dotenv  # Loads GEMINI_API_KEY from a .env file into the environment.
from google import genai  # Official Google Gen AI SDK for client and model calls.
from google.genai import types  # Configuration and tool types for Gemini requests.

load_dotenv()
client = genai.Client()  # Automatically reads GEMINI_API_KEY from the environment.
MODEL_ID = "gemini-3.5-flash-lite"

# Local sample order records standing in for a real database or order service
SAMPLE_ORDERS = {
    "QDF-8821": {"status": "In Transit", "eta": "Tomorrow by 4:00 PM", "amount_ngn": 45000},
    "QDF-9004": {"status": "Delivered", "eta": "Delivered yesterday", "amount_ngn": 18500},
}


# Type hints and docstring help Gemini understand when to call this tool and what arguments to pass.
def check_order_status(order_id: str) -> dict:
    """Look up delivery status, ETA, and order amount in NGN for a given order ID."""
    print(f"[TOOL CALLED] check_order_status(order_id='{order_id}')")
    return SAMPLE_ORDERS.get(order_id.upper(), {"error": "Order not found"})


# Passing a Python function in `tools` enables automatic function calling in the SDK:
# Gemini decides if a tool is needed, the SDK executes the Python function, and sends the result back to Gemini.
def run_support_agent(user_question: str) -> str:
    response = client.models.generate_content(
        model=MODEL_ID,
        contents=user_question,
        config=types.GenerateContentConfig(
            tools=[check_order_status],
            system_instruction="You are a helpful e-commerce support agent. Use your tools whenever a customer asks about an order status.",
            temperature=0.1,
        ),
    )
    return response.text


if __name__ == "__main__":
    for question in [
        "Hi, can you check where my order QDF-8821 is?",
        "What is 2 + 2?",
    ]:
        print(f"Question: {question}")
        print(f"Answer: {run_support_agent(question)}\n" + "-" * 50)