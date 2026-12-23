
import asyncio
import ssl
import os
import httpx

from app.services.llm_adapter import get_gigachat_token, MODEL


async def main():
    context = ssl.create_default_context()

    bundle = os.getenv("GIGACHAT_CA_BUNDLE")
    if bundle:
        context.load_verify_locations(cafile=bundle)

    token = await get_gigachat_token()

    print("TOKEN RECEIVED:", bool(token))
    print("CURRENT MODEL:", MODEL)

    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/json",
    }

    async with httpx.AsyncClient(
        verify=context,
        timeout=30,
        trust_env=False
    ) as client:

        print("\n===== AVAILABLE MODELS =====")

        response = await client.get(
            "https://api.giga.chat/v1/models",
            headers=headers
        )

        print("STATUS:", response.status_code)
        print("BODY:", response.text)

        print("\n===== GENERATION TEST =====")

        response = await client.post(
            "https://api.giga.chat/v1/chat/completions",
            headers=headers,
            json={
                "model": MODEL,
                "messages": [
                    {
                        "role": "user",
                        "content": "Сколько будет 2+2?"
                    }
                ],
                "stream": False,
                "max_tokens": 50
            }
        )

        print("STATUS:", response.status_code)
        print("SERVER:", response.headers.get("server"))
        print("CONTENT TYPE:", response.headers.get("content-type"))
        print("BODY:", response.text)


asyncio.run(main())
