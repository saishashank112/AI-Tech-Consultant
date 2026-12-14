from apscheduler.schedulers.asyncio import AsyncIOScheduler

from app.services.brain import Brain


def schedule(brain: Brain) -> AsyncIOScheduler:
    scheduler = AsyncIOScheduler(timezone="UTC")

    async def daily():
        brain.start()

    scheduler.add_job(
        daily, "cron", hour=2, minute=0, coalesce=True, misfire_grace_time=3600
    )
    scheduler.start()
    return scheduler
