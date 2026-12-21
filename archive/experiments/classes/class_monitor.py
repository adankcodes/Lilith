import time
import webbrowser
from gmail_checker import get_class_link, get_confirmation_link
from class_joiner import join_class
import asyncio

def monitor():
    print("Lilith is monitoring for upcoming classes...")
    registered_links = set()
    
    while True:
        # Check for new class registration links
        link = get_class_link()
        
        if link and link not in registered_links:
            print(f"Class detected — registering automatically")
            registered_links.add(link)
            asyncio.run(join_class(link))
            
            # Now wait for confirmation email and open it
            print("Waiting for confirmation email...")
            for _ in range(12):
                time.sleep(10)
                confirm_link = get_confirmation_link()
                if confirm_link:
                    print(f"Confirmation found — opening join link")
                    webbrowser.open(confirm_link)
                    break
        
        # Check every 5 minutes
        time.sleep(3600)

if __name__ == "__main__":
    monitor()