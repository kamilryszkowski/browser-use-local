import asyncio
from browser_use import Agent, Browser, ChatOpenAI

async def main():
    llm = ChatOpenAI(
        model="qwen3-vl",
        api_key="not-needed",
        base_url="http://localhost:1234/v1",  # LM Studio
    )

    browser = Browser(
        window_size={'width': 1200, 'height': 900}
    )

    agent = Agent(
        task="Go to posthog.com and find what the limits of the free tier are, and what the pricing is after that.",
        llm=llm,
        browser=browser,
        use_vision=True,
    )

    result = await agent.run()
    print(result)

if __name__ == "__main__":
    asyncio.run(main())