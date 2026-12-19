from fastapi import HTTPException, status
import redis

from ..config import settings


class RedisRateLimiter:
    """Small fixed-window limiter backed by Redis for multi-instance safety."""

    def __init__(self, client=None):
        self.client = client or redis.Redis.from_url(
            settings.redis_url,
            decode_responses=True,
            socket_connect_timeout=2,
            socket_timeout=2,
        )

    _INCREMENT_SCRIPT = """
    local count = redis.call('INCR', KEYS[1])
    if count == 1 then
      redis.call('EXPIRE', KEYS[1], ARGV[1])
    end
    return count
    """

    def check(self, key: str) -> None:
        redis_key = f"ride-split:login:{key}"
        try:
            if hasattr(self.client, "register_script"):
                count = self.client.register_script(self._INCREMENT_SCRIPT)(
                    keys=[redis_key],
                    args=[settings.login_rate_window_seconds],
                )
            else:
                # Test doubles may expose only the primitive operations. The
                # production Redis client always takes the atomic script path.
                count = self.client.incr(redis_key)
                if count == 1:
                    self.client.expire(redis_key, settings.login_rate_window_seconds)
        except redis.RedisError as error:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Authentication rate limiting is temporarily unavailable.",
            ) from error

        if count > settings.login_rate_limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many login attempts. Try again later.",
            )
