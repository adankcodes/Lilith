import os
import base64
import re
from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import build

SCOPES = ["https://www.googleapis.com/auth/gmail.readonly"]

def get_gmail_service():
    creds = None
    if os.path.exists("token.json"):
        creds = Credentials.from_authorized_user_file("token.json", SCOPES)
    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
        else:
            flow = InstalledAppFlow.from_client_secrets_file("credentials.json", SCOPES)
            creds = flow.run_local_server(port=0)
        with open("token.json", "w") as token:
            token.write(creds.to_json())
    return build("gmail", "v1", credentials=creds)

def get_class_link():
    service = get_gmail_service()
    
    results = service.users().messages().list(
        userId="me",
        q="from:tech@futurense.com newer_than:2h",
        maxResults=5
    ).execute()
    
    messages = results.get("messages", [])
    
    if not messages:
        return None
    
    for msg in messages:
        full_msg = service.users().messages().get(
            userId="me",
            id=msg["id"],
            format="full"
        ).execute()
        
        payload = full_msg.get("payload", {})
        body = ""
        
        if "parts" in payload:
            for part in payload["parts"]:
                if part["mimeType"] == "text/html":
                    body = base64.urlsafe_b64decode(part["body"]["data"]).decode("utf-8")
                    break
        elif "body" in payload:
            body = base64.urlsafe_b64decode(payload["body"]["data"]).decode("utf-8")
        
        match = re.search(r'https://futurense\.zoom\.us/meeting/register/[A-Za-z0-9_\-]+', body)
    if match:
        url = match.group(0)
        print(f"Raw extracted URL: '{url}'")
        return url
    
    return None

if __name__ == "__main__":
    link = get_class_link()
    if link:
        print(f"Found class link: {link}")
    else:
        print("No upcoming class found.")

def get_confirmation_link():
    service = get_gmail_service()
    
    results = service.users().messages().list(
        userId="me",
        q="from:no-reply@zoom.us subject:confirmation newer_than:1h",
        maxResults=3
    ).execute()
    
    messages = results.get("messages", [])
    
    if not messages:
        return None
    
    for msg in messages:
        full_msg = service.users().messages().get(
            userId="me",
            id=msg["id"],
            format="full"
        ).execute()
        
        payload = full_msg.get("payload", {})
        body = ""
        
        if "parts" in payload:
            for part in payload["parts"]:
                if part["mimeType"] == "text/html":
                    body = base64.urlsafe_b64decode(part["body"]["data"]).decode("utf-8")
                    break
        elif "body" in payload:
            body = base64.urlsafe_b64decode(payload["body"]["data"]).decode("utf-8")
        
        match = re.search(r'https://futurense\.zoom\.us/meeting/register/[A-Za-z0-9_\-]+', body)
        if match:
            url = match.group(0)
            return url
    
    return None
