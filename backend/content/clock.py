"""Single source of "now" for the content module, so tests can patch it."""

from django.utils import timezone


def now():
    return timezone.now()


def today():
    return timezone.localdate(now())
