from rest_framework.pagination import PageNumberPagination


class StandardPagination(PageNumberPagination):
    """25 items per page; `?page_size=N` (max 500) lets the UI load small lookup lists."""

    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 500
