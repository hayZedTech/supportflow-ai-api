from typing import Literal, Optional
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

load_dotenv()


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


def analyze_customer_message(ticket_text: str) -> TicketAnalysis:
    client = genai.Client()
    response = client.models.generate_content(
        model="gemini-3.5-flash-lite",
        contents=f"Triage this support ticket:\n{ticket_text}",
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=TicketAnalysis,
            temperature=0.1,
        ),
    )
    return TicketAnalysis.model_validate_json(response.text)


def draft_support_reply(
    ticket_text: str,
    category: str,
    urgency: str,
    customer_email: Optional[str] = None,
) -> str:
    client = genai.Client()
    recipient_hint = f"Customer email: {customer_email}\n" if customer_email else ""
    prompt = (
        "Write a concise, empathetic, professional customer support reply email (3 to 5 sentences max, plain text, no placeholders like [Your Name] other than 'SupportFlow Support Team'). "
        "Acknowledge the issue directly, mention next steps appropriate for the urgency level, and do not promise refunds or fixes you cannot verify.\n\n"
        f"{recipient_hint}Category: {category}\nUrgency: {urgency}\nCustomer Message: {ticket_text}"
    )
    response = client.models.generate_content(
        model="gemini-3.5-flash-lite",
        contents=prompt,
        config=types.GenerateContentConfig(temperature=0.2),
    )
    return (response.text or "").strip()


if __name__ == "__main__":
    sample_ticket = "Checkout fails with 500 error for all customers since 5:00 PM."
    result = analyze_customer_message(sample_ticket)
    print(result.model_dump_json(indent=2))
    if result.urgency == "high":
        print("ALERT: Trigger high-priority escalation workflow.")
