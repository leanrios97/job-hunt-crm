"""Read-only tools: searches, single records with their timelines, and summaries."""

from django.db.models import Count, Q

from tracker.models import (
    ApplicationEvent,
    ApplicationSource,
    ApplicationStage,
    ApplicationStatus,
    Attachment,
    Company,
    Contact,
    JobApplication,
    Prospect,
    local_today,
)
from tracker.serializers import POSTING_FIELDS

from .. import attachments as files
from .registry import Blocks, ToolError, boolean, dumps, integer, register_tool, string
from .rows import (
    APPLICATIONS,
    CONTACTS,
    DEFAULT_LIMIT,
    MAX_EVENTS,
    MAX_LIMIT,
    PROSPECTS,
    application_row,
    application_rows,
    attachment_row,
    company_row,
    contact_row,
    event_row,
    get,
    page,
    prospect_row,
)
from .write import PROSPECT_ACTIONS, close_reasons

# Rows per list in get_dashboard_summary (the counts cover everything).
DASHBOARD_ROWS = 10

LIMIT = integer(f"Maximum number of results (default {DEFAULT_LIMIT}, at most {MAX_LIMIT}).")


@register_tool(
    "list_application_attachments",
    "List the files attached to an application, with their ids. `readable` says whether "
    "read_attachment can open each one.",
    {"application_id": integer("Application id."), "limit": LIMIT},
    required=["application_id"],
)
def list_application_attachments(arguments):
    application = get(APPLICATIONS, arguments["application_id"], "Application")
    queryset = Attachment.objects.visible().filter(application=application)
    return page(queryset, arguments, attachment_row)


@register_tool(
    "read_attachment",
    "Read a stored PDF or image. Only call this when you need the content: every file you "
    "read is sent again with each later message of the conversation.",
    {"attachment_id": integer("Attachment id.")},
    required=["attachment_id"],
)
def read_attachment(arguments):
    attachment = get(Attachment.objects.visible(), arguments["attachment_id"], "Attachment")
    if problem := files.read_problem(attachment):
        raise ToolError(problem)
    return Blocks([{"type": "text", "text": dumps(attachment_row(attachment))}, files.reference(attachment)])


@register_tool(
    "search_applications",
    "Search job applications. Call this to find applications by text, company, status, "
    "work mode, seniority or staleness before reading or changing one, and to answer "
    "questions such as 'which applications are stale?'. Returns compact rows with their ids.",
    {
        "text": string("Matches position title, company name, notes or contact names."),
        "status": string("Status key (see list_catalog), e.g. applied, interviewing."),
        "company": string("Part of the company name."),
        "work_mode": string("Work mode.", enum=JobApplication.WorkMode.values),
        "seniority": string("Seniority level.", enum=JobApplication.Seniority.values),
        "is_stale": boolean("true: only stale applications; false: only non-stale ones."),
        "limit": LIMIT,
    },
)
def search_applications(arguments):
    queryset = APPLICATIONS
    if text := arguments.get("text"):
        queryset = queryset.filter(
            Q(position_title__icontains=text)
            | Q(company__name__icontains=text)
            | Q(notes__icontains=text)
            | Q(contacts__full_name__icontains=text)
        ).distinct()
    if status := arguments.get("status"):
        queryset = queryset.filter(status_id=status)
    if company := arguments.get("company"):
        queryset = queryset.filter(company__name__icontains=company)
    for field in ("work_mode", "seniority"):
        if value := arguments.get(field):
            queryset = queryset.filter(**{field: value})
    if (is_stale := arguments.get("is_stale")) is not None:
        queryset = queryset.stale() if is_stale else queryset.not_stale()
    return page(queryset, arguments, application_rows())


@register_tool(
    "get_application",
    "Read one job application with its contacts and timeline events. Call this before "
    "updating an application, or when the user asks about a specific one.",
    {"id": integer("Application id.")},
    required=["id"],
)
def get_application(arguments):
    app = get(
        APPLICATIONS.select_related("cv_variant").prefetch_related("contacts"),
        arguments["id"],
        "Application",
    )
    events = app.events.select_related("contact")[:MAX_EVENTS]
    return {
        **application_row(app),
        "job_url": app.job_url,
        "source": app.source_id,
        "source_label": str(app.source),
        "salary_expectation": app.salary_expectation,
        **{field: getattr(app, field) for field in POSTING_FIELDS},
        "notes": app.notes,
        "days_since_last_contact": app.days_since_last_contact,
        "cv_variant_id": app.cv_variant_id,
        "cv_variant": app.cv_variant.name if app.cv_variant_id else None,
        "contacts": [{"id": c.pk, "full_name": c.full_name} for c in app.contacts.all()],
        "events": [event_row(e) for e in events],
    }


@register_tool(
    "search_companies",
    "Search companies by name, industry, location or notes. Call this to find a company id "
    "before creating an application, contact or prospect for it.",
    {"text": string("Text to search for."), "limit": LIMIT},
)
def search_companies(arguments):
    queryset = Company.objects.annotate(application_count=Count("applications")).order_by("name")
    if text := arguments.get("text"):
        queryset = queryset.filter(
            Q(name__icontains=text)
            | Q(industry__icontains=text)
            | Q(location__icontains=text)
            | Q(notes__icontains=text)
        )
    return page(
        queryset,
        arguments,
        lambda c: {**company_row(c), "application_count": c.application_count},
    )


@register_tool(
    "get_company",
    "Read one company with its applications, contacts and prospects.",
    {"id": integer("Company id.")},
    required=["id"],
)
def get_company(arguments):
    company = get(Company.objects.all(), arguments["id"], "Company")
    return {
        **company_row(company),
        "notes": company.notes,
        "applications": [
            {"id": a.pk, "position_title": a.position_title, "status": a.status_id}
            for a in company.applications.all()
        ],
        "contacts": [
            {"id": c.pk, "full_name": c.full_name, "role": c.role}
            for c in company.contacts.all()
        ],
        "prospects": [
            {"id": p.pk, "status": p.status, "contact": p.contact.full_name if p.contact_id else None}
            for p in company.prospects.select_related("contact")
        ],
    }


@register_tool(
    "search_contacts",
    "Search contacts (recruiters and decision makers: founders, C-level, engineering "
    "leaders, tech leads) by name, email, role or company name, by level, and by whether "
    "they were already contacted (have a prospect).",
    {
        "text": string("Text to search for."),
        "company_id": integer("Only contacts of this company."),
        "level": {
            "type": "array",
            "items": {"type": "string", "enum": Contact.Level.values},
            "description": "Only contacts with one of these levels.",
        },
        "contacted": boolean(
            "true: only contacts with at least one prospect; false: only those without any."
        ),
        "limit": LIMIT,
    },
)
def search_contacts(arguments):
    queryset = CONTACTS
    if text := arguments.get("text"):
        queryset = queryset.filter(
            Q(full_name__icontains=text)
            | Q(email__icontains=text)
            | Q(role__icontains=text)
            | Q(company__name__icontains=text)
        )
    if company_id := arguments.get("company_id"):
        queryset = queryset.filter(company_id=company_id)
    if levels := arguments.get("level"):
        queryset = queryset.filter(level__in=levels)
    if (contacted := arguments.get("contacted")) is not None:
        queryset = queryset.filter(has_prospect=contacted)
    return page(queryset, arguments, contact_row)


@register_tool(
    "get_contact",
    "Read one contact with the applications and prospects they are linked to.",
    {"id": integer("Contact id.")},
    required=["id"],
)
def get_contact(arguments):
    contact = get(CONTACTS, arguments["id"], "Contact")
    return {
        **contact_row(contact),
        "phone": contact.phone,
        "linkedin_url": contact.linkedin_url,
        "notes": contact.notes,
        "applications": [
            {"id": a.pk, "position_title": a.position_title, "company": a.company.name,
             "status": a.status_id}
            for a in contact.applications.select_related("company")
        ],
        "prospects": [
            {"id": p.pk, "company": p.company.name, "status": p.status,
             "status_label": p.get_status_display()}
            for p in contact.prospects.select_related("company").order_by("id")
        ],
    }


@register_tool(
    "search_prospects",
    "Search cold-outreach prospects by text, status or segment, or list the ones whose "
    "follow-up is due.",
    {
        "text": string("Matches company name, contact name, hook or notes."),
        "contact_id": integer("Only prospects that target this contact."),
        "status": string("Prospect status.", enum=Prospect.Status.values),
        "segment": string("Prospect segment.", enum=Prospect.Segment.values),
        "overdue": boolean("true: only open prospects whose next step is due today or earlier."),
        "limit": LIMIT,
    },
)
def search_prospects(arguments):
    queryset = PROSPECTS
    if text := arguments.get("text"):
        queryset = queryset.filter(
            Q(company__name__icontains=text)
            | Q(contact__full_name__icontains=text)
            | Q(hook__icontains=text)
            | Q(notes__icontains=text)
        )
    if contact_id := arguments.get("contact_id"):
        queryset = queryset.filter(contact_id=contact_id)
    if status := arguments.get("status"):
        queryset = queryset.filter(status=status)
    if segment := arguments.get("segment"):
        queryset = queryset.filter(segment=segment)
    if (overdue := arguments.get("overdue")) is not None:
        due = Prospect.objects.next_action_due().values("pk")
        queryset = queryset.filter(pk__in=due) if overdue else queryset.exclude(pk__in=due)
    return page(queryset, arguments, prospect_row)


@register_tool(
    "get_prospect",
    "Read one prospect with its outreach content, cadence dates and timeline.",
    {"id": integer("Prospect id.")},
    required=["id"],
)
def get_prospect(arguments):
    prospect = get(PROSPECTS, arguments["id"], "Prospect")
    return {
        **prospect_row(prospect),
        "language": prospect.language,
        "hook": prospect.hook,
        "message": prospect.message,
        "notes": prospect.notes,
        "sent_at": prospect.sent_at,
        "follow_up_1_at": prospect.follow_up_1_at,
        "follow_up_2_at": prospect.follow_up_2_at,
        "events": [event_row(e) for e in prospect.events.select_related("contact")[:MAX_EVENTS]],
    }


@register_tool(
    "get_dashboard_summary",
    "Overview of the job search: totals per status, stale applications, next steps due "
    "and prospect follow-ups due. Call this for 'how am I doing?' or 'what should I do "
    "today?' questions.",
)
def get_dashboard_summary(arguments):
    counts = dict(JobApplication.objects.values_list("status").annotate(n=Count("id")).order_by())
    status_counts = {
        key: counts.get(key, 0) for key in ApplicationStatus.objects.values_list("key", flat=True)
    }
    stale = APPLICATIONS.stale().order_by("reference_date")
    due = APPLICATIONS.next_action_due().order_by("next_action_due", "id")
    row = application_rows()
    return {
        "today": local_today(),
        "total": sum(status_counts.values()),
        "status_counts": status_counts,
        "stale_count": stale.count(),
        "stale": [row(app) for app in stale[:DASHBOARD_ROWS]],
        "next_actions_due_count": due.count(),
        "next_actions": [row(app) for app in due[:DASHBOARD_ROWS]],
        "prospects_due_count": Prospect.objects.next_action_due().count(),
    }


@register_tool(
    "list_catalog",
    "List the valid keys and labels for application statuses, sources and stages, event "
    "types, and prospect options. Call this before setting a status, source, stage or event "
    "type you are not sure about.",
)
def list_catalog(arguments):
    def items(model, *extra):
        return [
            {"key": i.key, "label": str(i), "is_active": i.is_active,
             **{name: getattr(i, name) for name in extra}}
            for i in model.objects.all()
        ]

    return {
        "statuses": items(ApplicationStatus, "is_closed"),
        "sources": items(ApplicationSource),
        "stages": items(ApplicationStage),
        "event_types": ApplicationEvent.EventType.values,
        "prospect_segments": Prospect.Segment.values,
        "prospect_channels": Prospect.Channel.values,
        "prospect_languages": Prospect.Language.values,
        "prospect_statuses": Prospect.Status.values,
        "prospect_close_reasons": close_reasons(),
        "prospect_actions": list(PROSPECT_ACTIONS),
    }
