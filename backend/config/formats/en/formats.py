# Day-first (Argentine) display formats for the admin and any server-rendered text.
# Only output formats are overridden; input formats keep Django's defaults.
# https://docs.djangoproject.com/en/5.2/ref/templates/builtins/#date
DATE_FORMAT = "d/m/Y"
SHORT_DATE_FORMAT = "d/m/Y"
DATETIME_FORMAT = "d/m/Y H:i"
SHORT_DATETIME_FORMAT = "d/m/Y H:i"
TIME_FORMAT = "H:i"
MONTH_DAY_FORMAT = "j F"
YEAR_MONTH_FORMAT = "F Y"
FIRST_DAY_OF_WEEK = 1  # Monday
