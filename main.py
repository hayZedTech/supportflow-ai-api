from dotenv import load_dotenv  # Imports load_dotenv so the script can read variables from a .env file.
from google import genai  # Imports the official Google Gen AI SDK.

load_dotenv()  # Loads environment variables like GEMINI_API_KEY from the .env file.
client = genai.Client()  # Creates the client using GEMINI_API_KEY from the environment.
response = client.models.generate_content(  # Sends a prompt to Gemini and waits for the response.
    model="gemini-3.5-flash-lite",  # Selects the gemini-3.5-flash-lite model.
    contents="Say hello and explain what an API is in 1 short sentence.",  # Provides the prompt text.
)
print(response.text)  # Prints the model's text reply to the console.