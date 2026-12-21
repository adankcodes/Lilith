import asyncio
from playwright.async_api import async_playwright

async def join_class(registration_url):
    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=False,
            slow_mo=500
        )
        
        context = await browser.new_context()
        page = await context.new_page()

        print(f"Opening registration URL: {registration_url}")
        await page.goto(registration_url)
        await page.wait_for_timeout(5000)

        # Fill in the registration form
        await page.wait_for_selector("#question_first_name")
        await page.fill("#question_first_name", "Adan")
        await page.fill("#question_last_name", "Khan")
        await page.fill("#question_email", "b25bs3308@iitj.ac.in")
        print("Filled registration form")
        await page.wait_for_timeout(5000)

        # Click the Register button
        register_button = page.locator("span.zoom-button__label", has_text="Register")
        await register_button.click()
        print("Clicked Register button")
        await page.wait_for_timeout(5000)

        # Check what page we landed on
        content = await page.content()

        if "join from your browser" in content.lower():
            print("Found 'Join from browser' — clicking it")
            join_button = page.get_by_text("Join from your browser", exact=False)
            await join_button.click()
            await page.wait_for_timeout(5000)

        elif "send another email" in content.lower() or "resend" in content.lower():
            print("Confirmation page — clicking resend")
            resend_button = page.get_by_text("send another email", exact=False)
            await resend_button.click()
            print("Confirmation email sent — check your inbox")
            await page.wait_for_timeout(5000)

        else:
            print("Unknown page state")
            print("Page preview:", content[:500])

        print("Done. Keeping browser open.")
        await page.wait_for_timeout(60000)


if __name__ == "__main__":
    print("Script starting...")
    test_url = "https://futurense.zoom.us/meeting/register/ThxeVHZNTIucpeOd-xMe2A"
    try:
        asyncio.run(join_class(test_url))
    except Exception as e:
        print(f"Error: {e}")
    print("Script ended.")