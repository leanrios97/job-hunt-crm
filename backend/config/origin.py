from django.conf import settings


def origin_allowed(request):
    """CSRF guard for this cookie-less, unauthenticated API: a browser always sends Origin
    on a cross-site POST, so a foreign one is refused. Requests without Origin (curl,
    same-origin navigations in old browsers) are not from another site."""
    origin = request.headers.get("Origin")
    if not origin:
        return True
    allowed = {*settings.CSRF_TRUSTED_ORIGINS, *settings.CORS_ALLOWED_ORIGINS}
    return origin in allowed or origin == f"{request.scheme}://{request.get_host()}"
