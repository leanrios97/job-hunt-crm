"""Assistant tools for the content module (the adapter to `assistant.tools`).

Same conventions as the CRM tools: every write goes through the same serializers as the REST
API (so validation is identical), publications through the atomic `publications` service, and
errors come back as `ToolError`s the model can act on. Imported by `assistant/tools/__init__.py`.

Deleting is the one thing the CRM tools never do. Here each `delete_content_*` tool refuses to
run unless it gets `confirm=true`, and the descriptions tell the model to ask the user first;
the cascade of what a delete removes is reported back.
"""

from django.db.models import Q

from assistant.tools.registry import (
    ToolError,
    boolean,
    integer,
    obj,
    register_tool,
    string,
)
from assistant.tools.rows import DEFAULT_LIMIT, MAX_LIMIT, get, page, save

from .. import publications, reports
from ..models import (
    Account,
    ContentProject,
    Idea,
    MetricSnapshot,
    Piece,
    PlatformVariant,
    Topic,
)
from ..serializers import (
    AccountSerializer,
    ContentProjectSerializer,
    IdeaSerializer,
    MetricSnapshotSerializer,
    PieceSerializer,
    PlatformVariantSerializer,
    TopicSerializer,
)
from . import ai

DATE = "ISO date, YYYY-MM-DD."
DATETIME = "ISO date-time, e.g. 2026-11-20T15:00:00Z."
LIMIT = integer(f"Maximum number of results (default {DEFAULT_LIMIT}, at most {MAX_LIMIT}).")
METRIC_FIELDS = ("views", "likes", "comments", "saves", "shares", "clicks")

PROJECT_ID = integer("Content project id.")


def payload(arguments, exclude=("id", "confirm")):
    """Tool inputs name foreign keys `<thing>_id`; the serializers call them `<thing>`."""
    return {
        (k[:-3] if k.endswith("_id") else k): v for k, v in arguments.items() if k not in exclude
    }


def _data(serializer_class, instance):
    return serializer_class(instance).data


def variant_row(variant):
    return {
        **PlatformVariantSerializer(variant).data,
        "piece_title": variant.piece.title,
        "platform": variant.account.platform,
        "handle": variant.account.handle,
    }


def _latest_metrics(variant):
    snapshot = variant.metrics.order_by("-date", "-id").first()
    return MetricSnapshotSerializer(snapshot).data if snapshot else None


# --- Generic CRUD ---------------------------------------------------------------

PROJECTS = ContentProject.objects.all()
ACCOUNTS = Account.objects.select_related("project")
TOPICS = Topic.objects.all()
IDEAS = Idea.objects.all()
PIECES = Piece.objects.all()
VARIANTS = PlatformVariant.objects.select_related("piece", "account")
METRICS = MetricSnapshot.objects.all()

# Names the delete result gives to what a cascade removes.
CASCADE_NAMES = {
    Account: "accounts",
    Topic: "topics",
    Idea: "ideas",
    Piece: "pieces",
    PlatformVariant: "publications",
    MetricSnapshot: "metrics",
}


def _cascade(instance):
    """What deleting `instance` also removes, as {name: count}."""
    from django.db.models.deletion import Collector

    collector = Collector(using=instance._state.db or "default")
    collector.collect([instance])
    counts = {}
    for model, rows in collector.data.items():
        if model is type(instance) or model not in CASCADE_NAMES:
            continue
        counts[CASCADE_NAMES[model]] = len(rows)
    return counts


CONFIRM = boolean(
    "Must be true. Deleting cannot be undone: ask the user first and send true only after "
    "they explicitly agree."
)


def _register_delete(name, label, queryset, describe):
    @register_tool(
        name,
        f"Permanently delete a {label} (and whatever depends on it, which is reported back). "
        "Ask the user to confirm before calling, then send confirm=true.",
        {"id": integer(f"{label.capitalize()} id."), "confirm": CONFIRM},
        required=["id", "confirm"],
        writes=True,
    )
    def delete(arguments):
        if arguments["confirm"] is not True:
            raise ToolError(
                f"Deleting needs the user's explicit confirmation: ask them, then call again with confirm=true."
            )
        instance = get(queryset, arguments["id"], label.capitalize())
        name_ = describe(instance)
        also = _cascade(instance)
        instance.delete()
        return {"deleted": True, "id": arguments["id"], "name": name_, "also_deleted": also}

    delete.__name__ = name
    return delete


# --- Projects -------------------------------------------------------------------

PROJECT_FIELDS = {
    "name": string("Unique project (niche) name."),
    "description": string("What the niche is about."),
}


@register_tool(
    "list_content_projects",
    "List the content projects (niches) with their ids. Call this to find a project id.",
    {"limit": LIMIT},
)
def list_content_projects(arguments):
    return page(PROJECTS, arguments, lambda p: _data(ContentProjectSerializer, p))


@register_tool(
    "get_content_project",
    "Read one content project with its accounts, topics and counts.",
    {"id": PROJECT_ID},
    required=["id"],
)
def get_content_project(arguments):
    project = get(PROJECTS, arguments["id"], "Project")
    return {
        **_data(ContentProjectSerializer, project),
        "accounts": [_data(AccountSerializer, a) for a in project.accounts.all()],
        "topics": [_data(TopicSerializer, t) for t in project.topics.all()],
        "counts": {
            "topics": project.topics.count(),
            "ideas": project.ideas.count(),
            "pieces": project.pieces.count(),
            "accounts": project.accounts.count(),
        },
    }


@register_tool(
    "create_content_project",
    "Create a content project (a niche). Everything else in Content lives inside one.",
    PROJECT_FIELDS,
    required=["name"],
    writes=True,
)
def create_content_project(arguments):
    return _data(ContentProjectSerializer, save(ContentProjectSerializer(data=payload(arguments))))


@register_tool(
    "update_content_project",
    "Change some fields of a content project. Only send the fields that change.",
    {"id": PROJECT_ID, **PROJECT_FIELDS},
    required=["id"],
    writes=True,
)
def update_content_project(arguments):
    project = get(PROJECTS, arguments["id"], "Project")
    saved = save(ContentProjectSerializer(project, data=payload(arguments), partial=True))
    return _data(ContentProjectSerializer, saved)


_register_delete("delete_content_project", "content project", PROJECTS, lambda p: p.name)

# --- Accounts -------------------------------------------------------------------

ACCOUNT_FIELDS = {
    "platform": string("Platform.", enum=Account.Platform.values),
    "handle": string("Account handle, e.g. @user."),
    "url": string("Profile URL."),
}


@register_tool(
    "list_content_accounts",
    "List the social accounts of the content projects.",
    {"project_id": PROJECT_ID, "limit": LIMIT},
)
def list_content_accounts(arguments):
    queryset = ACCOUNTS
    if project_id := arguments.get("project_id"):
        queryset = queryset.filter(project_id=project_id)
    return page(queryset, arguments, lambda a: _data(AccountSerializer, a))


@register_tool(
    "create_content_account",
    "Create a social account (platform + handle) in a content project.",
    {"project_id": PROJECT_ID, **ACCOUNT_FIELDS},
    required=["project_id", "platform", "handle"],
    writes=True,
)
def create_content_account(arguments):
    return _data(AccountSerializer, save(AccountSerializer(data=payload(arguments))))


@register_tool(
    "update_content_account",
    "Change some fields of a social account. Only send the fields that change.",
    {"id": integer("Account id."), "project_id": PROJECT_ID, **ACCOUNT_FIELDS},
    required=["id"],
    writes=True,
)
def update_content_account(arguments):
    account = get(ACCOUNTS, arguments["id"], "Account")
    return _data(AccountSerializer, save(AccountSerializer(account, data=payload(arguments), partial=True)))


_register_delete("delete_content_account", "content account", ACCOUNTS, lambda a: f"{a.platform}:{a.handle}")

# --- Topics ---------------------------------------------------------------------

TOPIC_FIELDS = {"name": string("Topic name, unique in the project."), "description": string("Description.")}


@register_tool(
    "list_content_topics",
    "List the topics of the content projects.",
    {"project_id": PROJECT_ID, "limit": LIMIT},
)
def list_content_topics(arguments):
    queryset = TOPICS
    if project_id := arguments.get("project_id"):
        queryset = queryset.filter(project_id=project_id)
    return page(queryset, arguments, lambda t: _data(TopicSerializer, t))


@register_tool(
    "create_content_topic",
    "Create a topic in a content project.",
    {"project_id": PROJECT_ID, **TOPIC_FIELDS},
    required=["project_id", "name"],
    writes=True,
)
def create_content_topic(arguments):
    return _data(TopicSerializer, save(TopicSerializer(data=payload(arguments))))


@register_tool(
    "update_content_topic",
    "Change some fields of a topic. Only send the fields that change.",
    {"id": integer("Topic id."), **TOPIC_FIELDS},
    required=["id"],
    writes=True,
)
def update_content_topic(arguments):
    topic = get(TOPICS, arguments["id"], "Topic")
    return _data(TopicSerializer, save(TopicSerializer(topic, data=payload(arguments), partial=True)))


_register_delete("delete_content_topic", "content topic", TOPICS, lambda t: t.name)

# --- Ideas ----------------------------------------------------------------------

IDEA_FIELDS = {
    "topic_id": integer("Topic of the same project, or null.", nullable=True),
    "title": string("Idea title."),
    "description": string("Short description of the content to make."),
    "status": string(
        "Idea status. Converting an idea into a piece is only possible from the app.",
        enum=[s for s in Idea.Status.values if s != Idea.Status.CONVERTED],
    ),
}


@register_tool(
    "list_content_ideas",
    "List content ideas, optionally of one project or status.",
    {
        "project_id": PROJECT_ID,
        "status": string("Idea status.", enum=Idea.Status.values),
        "limit": LIMIT,
    },
)
def list_content_ideas(arguments):
    queryset = IDEAS
    if project_id := arguments.get("project_id"):
        queryset = queryset.filter(project_id=project_id)
    if status := arguments.get("status"):
        queryset = queryset.filter(status=status)
    return page(queryset, arguments, lambda i: _data(IdeaSerializer, i))


@register_tool(
    "create_content_idea",
    "Create a content idea (a title plus a short description) in a project. It is saved as "
    "a manual idea.",
    {"project_id": PROJECT_ID, **IDEA_FIELDS},
    required=["project_id", "title"],
    writes=True,
)
def create_content_idea(arguments):
    return _data(IdeaSerializer, save(IdeaSerializer(data=payload(arguments))))


@register_tool(
    "update_content_idea",
    "Change some fields of an idea, e.g. accept or discard it. Only send the fields that change.",
    {"id": integer("Idea id."), **IDEA_FIELDS},
    required=["id"],
    writes=True,
)
def update_content_idea(arguments):
    idea = get(IDEAS, arguments["id"], "Idea")
    return _data(IdeaSerializer, save(IdeaSerializer(idea, data=payload(arguments), partial=True)))


_register_delete("delete_content_idea", "content idea", IDEAS, lambda i: i.title)

# --- Pieces ---------------------------------------------------------------------

PIECE_FIELDS = {
    "topic_id": integer("Topic of the same project, or null.", nullable=True),
    "format": string("Format.", enum=Piece.Format.values),
    "title": string("Piece title."),
    "description": string("Description."),
    "language": string("Language code, e.g. es."),
    "production_date": string(f"When it is to be produced, {DATE}", nullable=True),
    "production_done": boolean("Whether the piece is already produced."),
}


@register_tool(
    "list_content_pieces",
    "List content pieces (the master content), optionally of one project, by text or by "
    "whether they are produced.",
    {
        "project_id": PROJECT_ID,
        "text": string("Matches title or description."),
        "production_done": boolean("true: only produced pieces; false: only pending ones."),
        "limit": LIMIT,
    },
)
def list_content_pieces(arguments):
    queryset = PIECES
    if project_id := arguments.get("project_id"):
        queryset = queryset.filter(project_id=project_id)
    if text := arguments.get("text"):
        queryset = queryset.filter(Q(title__icontains=text) | Q(description__icontains=text))
    if (done := arguments.get("production_done")) is not None:
        queryset = queryset.filter(production_done=done)
    return page(queryset, arguments, lambda p: _data(PieceSerializer, p))


@register_tool(
    "get_content_piece",
    "Read one piece with its publications (per platform account) and their latest metrics.",
    {"id": integer("Piece id.")},
    required=["id"],
)
def get_content_piece(arguments):
    piece = get(PIECES, arguments["id"], "Piece")
    variants = VARIANTS.filter(piece=piece).order_by("created_at", "id")
    return {
        **_data(PieceSerializer, piece),
        "variants": [{**variant_row(v), "latest_metrics": _latest_metrics(v)} for v in variants],
    }


@register_tool(
    "create_content_piece",
    "Create a piece of content in a project. To also record where it is published, use "
    "create_content_publication instead.",
    {"project_id": PROJECT_ID, **PIECE_FIELDS},
    required=["project_id", "title"],
    writes=True,
)
def create_content_piece(arguments):
    return _data(PieceSerializer, save(PieceSerializer(data=payload(arguments))))


@register_tool(
    "update_content_piece",
    "Change some fields of a piece, e.g. mark it as produced. Only send the fields that change.",
    {"id": integer("Piece id."), **PIECE_FIELDS},
    required=["id"],
    writes=True,
)
def update_content_piece(arguments):
    piece = get(PIECES, arguments["id"], "Piece")
    return _data(PieceSerializer, save(PieceSerializer(piece, data=payload(arguments), partial=True)))


_register_delete("delete_content_piece", "content piece", PIECES, lambda p: p.title)

# --- Publications (platform variants) ---------------------------------------------

VARIANT_FIELDS = {
    "caption": string("Caption or text of the post."),
    "url": string("URL of the published post."),
    "status": string("Publication status.", enum=PlatformVariant.Status.values),
    "scheduled_at": string(f"When it is scheduled, {DATETIME} Required if status is scheduled.", nullable=True),
    "published_at": string(f"When it was published, {DATETIME} Required if status is published.", nullable=True),
}

METRIC_PROPERTIES = {
    "date": string(f"Date of the counters, {DATE} Defaults to the publication date."),
    **{field: integer(f"{field.capitalize()} count.") for field in METRIC_FIELDS},
}


@register_tool(
    "list_content_publications",
    "List publications (a piece on a platform account), optionally of one piece, account or status.",
    {
        "project_id": PROJECT_ID,
        "piece_id": integer("Piece id."),
        "account_id": integer("Account id."),
        "status": string("Publication status.", enum=PlatformVariant.Status.values),
        "limit": LIMIT,
    },
)
def list_content_publications(arguments):
    queryset = VARIANTS
    for field, lookup in (("project_id", "piece__project_id"), ("piece_id", "piece_id"), ("account_id", "account_id"), ("status", "status")):
        if value := arguments.get(field):
            queryset = queryset.filter(**{lookup: value})
    return page(queryset, arguments, variant_row)


@register_tool(
    "create_content_publication",
    "Record a publication in one atomic step: the piece (give piece_id of an existing one, or "
    "piece_title to create it), the platform account, its status/dates and optionally the "
    "first metrics (only for published content). If anything is invalid, nothing is created.",
    {
        "project_id": PROJECT_ID,
        "account_id": integer("Account id of the same project."),
        "piece_id": integer("Existing piece of the project. Do not combine with piece_title."),
        "piece_title": string("Title of a new piece to create."),
        "piece_description": string("Description of the new piece."),
        "piece_format": string("Format of the new piece.", enum=Piece.Format.values),
        "piece_topic_id": integer("Topic of the new piece, or null.", nullable=True),
        "piece_language": string("Language code of the new piece, e.g. es."),
        "production_date": string(f"Production date of the piece, {DATE}", nullable=True),
        "production_done": boolean("Whether the piece is produced."),
        "metrics": obj(METRIC_PROPERTIES),
        **VARIANT_FIELDS,
    },
    required=["project_id", "account_id", "status"],
    writes=True,
)
def create_content_publication(arguments):
    new_piece = {k[6:]: v for k, v in arguments.items() if k.startswith("piece_") and k != "piece_id"}
    if ("piece_id" in arguments) == bool(new_piece):
        raise ToolError({"piece": "Give either piece_id (an existing piece) or piece_title (a new one)."})
    if new_piece and "title" not in new_piece:
        raise ToolError({"piece": "A new piece needs piece_title."})
    if "topic_id" in new_piece:
        new_piece["topic"] = new_piece.pop("topic_id")
    plain = ("project_id", "account_id", "production_date", "production_done", "metrics", *VARIANT_FIELDS)
    raw = {(k[:-3] if k.endswith("_id") else k): arguments[k] for k in plain if k in arguments}
    raw["piece"] = arguments["piece_id"] if "piece_id" in arguments else new_piece
    try:
        piece, variant, metrics = publications.create_publication(raw)
    except publications.PublicationInvalid as exc:
        raise ToolError(exc.errors) from exc
    return {
        "piece": _data(PieceSerializer, piece),
        "variant": variant_row(variant),
        "metrics": _data(MetricSnapshotSerializer, metrics) if metrics else None,
    }


@register_tool(
    "update_content_publication",
    "Change some fields of a publication, e.g. mark it published with its date and URL. Only "
    "send the fields that change.",
    {"id": integer("Publication id."), "account_id": integer("Account id."), **VARIANT_FIELDS},
    required=["id"],
    writes=True,
)
def update_content_publication(arguments):
    variant = get(VARIANTS, arguments["id"], "Publication")
    saved = save(PlatformVariantSerializer(variant, data=payload(arguments), partial=True))
    return variant_row(saved)


_register_delete(
    "delete_content_publication",
    "content publication",
    VARIANTS,
    lambda v: f"{v.piece.title} @ {v.account.handle}",
)

# --- Metrics --------------------------------------------------------------------

METRIC_FIELDS_SCHEMA = {
    "date": string(f"Date of the counters, {DATE}"),
    **{field: integer(f"{field.capitalize()} count (0 or more).") for field in METRIC_FIELDS},
}


@register_tool(
    "list_content_metrics",
    "List the manually entered metric snapshots of a publication, newest first.",
    {"variant_id": integer("Publication id."), "limit": LIMIT},
    required=["variant_id"],
)
def list_content_metrics(arguments):
    get(VARIANTS, arguments["variant_id"], "Publication")
    queryset = METRICS.filter(variant_id=arguments["variant_id"])
    return page(queryset, arguments, lambda m: _data(MetricSnapshotSerializer, m))


@register_tool(
    "create_content_metric",
    "Add a metrics snapshot (views, likes, comments, saves, shares, clicks) for a publication "
    "on a date. One snapshot per publication and date.",
    {"variant_id": integer("Publication id."), **METRIC_FIELDS_SCHEMA},
    required=["variant_id", "date"],
    writes=True,
)
def create_content_metric(arguments):
    return _data(MetricSnapshotSerializer, save(MetricSnapshotSerializer(data=payload(arguments))))


@register_tool(
    "update_content_metric",
    "Correct a metrics snapshot. Only send the fields that change.",
    {"id": integer("Snapshot id."), **METRIC_FIELDS_SCHEMA},
    required=["id"],
    writes=True,
)
def update_content_metric(arguments):
    metric = get(METRICS, arguments["id"], "Metric snapshot")
    saved = save(MetricSnapshotSerializer(metric, data=payload(arguments), partial=True))
    return _data(MetricSnapshotSerializer, saved)


_register_delete("delete_content_metric", "content metric snapshot", METRICS, lambda m: f"{m.variant_id} {m.date}")

# --- Reports --------------------------------------------------------------------


@register_tool(
    "get_content_roadmap",
    "The weekly content board, one list per state: to_produce (pieces not produced yet that "
    "are planned for the week, overdue or undated), drafts (every draft publication), "
    "scheduled (publications scheduled that week plus overdue ones) and published (published "
    "that week). Items with overdue=true are late: a production date before today or a "
    "scheduled time already past. Overdue items appear in every week.",
    {
        "week": string(f"Any date in the week, {DATE} Defaults to the current week."),
        "project_id": PROJECT_ID,
    },
)
def get_content_roadmap(arguments):
    week = None
    if arguments.get("week"):
        try:
            week = reports.parse_week(arguments["week"])
        except reports.InvalidWeek as exc:
            raise ToolError({"week": str(exc)}) from None
    return reports.build_roadmap(week, arguments.get("project_id"))


@register_tool(
    "get_content_topic_summary",
    "Per-topic coverage and performance of a project (published count, views, results per format).",
    {"project_id": PROJECT_ID},
    required=["project_id"],
)
def get_content_topic_summary(arguments):
    return reports.build_topic_summary(get(PROJECTS, arguments["project_id"], "Project"))


# --- AI suggestions -------------------------------------------------------------


@register_tool(
    "suggest_content_ideas",
    "Ask Claude for new content ideas for a project. This costs money and counts against the "
    "daily AI cap of Content, so only call it when the user asks for suggestions. The ideas are "
    "saved as proposed AI ideas.",
    {
        "project_id": PROJECT_ID,
        "count": integer(f"How many ideas (default {ai.DEFAULT_COUNT}, at most {ai.MAX_COUNT})."),
    },
    required=["project_id"],
    writes=True,
)
def suggest_content_ideas(arguments):
    project = get(PROJECTS, arguments["project_id"], "Project")
    count = arguments.get("count", ai.DEFAULT_COUNT)
    if not 1 <= count <= ai.MAX_COUNT:
        raise ToolError({"count": f"Must be between 1 and {ai.MAX_COUNT}."})
    try:
        ideas, cost = ai.suggest_ideas(project, count)
    except (ai.DailyCapReached, ai.IdeasInProgress, ai.IdeasUnavailable, ai.IdeasFailed) as exc:
        raise ToolError(str(exc)) from exc
    return {
        "ideas": [_data(IdeaSerializer, i) for i in ideas],
        "cost_usd": float(round(cost, 6)),
        "budget": ai.budget(),
    }
