from typing import Literal  # Restricts string fields to fixed allowed values.
from dotenv import load_dotenv  # Loads environment variables from a .env file.
from google import genai  # Official Google Gen AI client SDK.
from google.genai import types  # Configuration classes for Gemini requests.
from pydantic import BaseModel, Field  # Data validation models and field metadata.

# Load GEMINI_API_KEY and other variables from .env into the environment
load_dotenv()


# Structured schema that Gemini must follow for every ticket
class TicketAnalysis(BaseModel):
    category: Literal["billing", "bug", "feature_request", "account"] = Field(
        description="Primary support topic"
    )
    urgency: Literal["low", "medium", "high"] = Field(
        description="How fast a human or workflow must respond"
    )
    summary: str = Field(description="One-sentence summary of the ticket")
    requires_escalation: bool = Field(
        description="True when urgency is high or account/billing access is blocked"
    )


# Analyze a support ticket and return a validated TicketAnalysis object
def analyze_customer_message(ticket_text: str) -> TicketAnalysis:
    client = genai.Client()  # Reads GEMINI_API_KEY from the environment automatically.
    response = client.models.generate_content(
        model="gemini-3.5-flash-lite",
        contents=f"Triage this support ticket:\n{ticket_text}",
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=TicketAnalysis,
            temperature=0.1,
        ),
    )
    return TicketAnalysis.model_validate_json(response.text)  # Parse and validate JSON output.


# Run a quick local test only when triage.py is executed directly
if __name__ == "__main__":
    sample_ticket = "Checkout fails with 500 error for all customers since 5:00 PM."
    result = analyze_customer_message(sample_ticket)
    print(result.model_dump_json(indent=2))
    if result.urgency == "high":
        print("ALERT: Trigger high-priority escalation workflow.")