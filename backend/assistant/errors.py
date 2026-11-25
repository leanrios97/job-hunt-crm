"""Error codes of the assistant: in `error` SSE events and in JSON error responses.

The frontend translates each code (`assistant.errors.<code>` in the locale files; a test
keeps them in sync). The English `message` that travels next to a code is diagnostic
only (logs, devtools): the UI never shows it.
"""

# Request rejected before the turn starts (HTTP status in the view).
NOT_CONFIGURED = "not_configured"  # 503: no API key
INVALID_REQUEST = "invalid_request"  # 400
TOO_LONG = "too_long"  # 400: message over the length limit
FORBIDDEN = "forbidden"  # 403: cross-site origin
BUSY = "busy"  # 409: thread already running a turn; 503: too many turns in progress
RATE_LIMITED = "rate_limited"  # 429 from the throttle, or from the Anthropic API
ATTACHMENT_INVALID = "attachment_invalid"  # 400: unknown, unreadable or too many files

# During the turn (error events).
THREAD_TOO_LONG = "thread_too_long"
ATTACHMENTS_TOO_LARGE = "attachments_too_large"  # the thread's files are over its budget
ATTACHMENT_UNAVAILABLE = "attachment_unavailable"  # a file of the thread is gone from disk
ATTACHMENT_UNREADABLE = "attachment_unreadable"  # a file could not be read now, retrying may work
ATTACHMENT_REJECTED = "attachment_rejected"  # the API refused a file
AUTH = "auth"
OVERLOADED = "overloaded"
UNAVAILABLE = "unavailable"
API_ERROR = "api_error"
REFUSAL = "refusal"
MAX_TOKENS = "max_tokens"  # cut off in the middle of a tool call
TRUNCATED = "truncated"  # the text answer was cut off
EMPTY_REPLY = "empty_reply"
TIMEOUT = "timeout"
INTERNAL = "internal"
DAILY_CAP = "daily_cap"  # a feature's daily AI spend cap is reached (e.g. the profile interview)

ALL = (
    NOT_CONFIGURED, INVALID_REQUEST, TOO_LONG, FORBIDDEN, BUSY, RATE_LIMITED, THREAD_TOO_LONG,
    AUTH, OVERLOADED, UNAVAILABLE, API_ERROR, REFUSAL, MAX_TOKENS, TRUNCATED, EMPTY_REPLY,
    TIMEOUT, INTERNAL, ATTACHMENT_INVALID, ATTACHMENTS_TOO_LARGE, ATTACHMENT_UNAVAILABLE,
    ATTACHMENT_UNREADABLE, ATTACHMENT_REJECTED, DAILY_CAP,
)
