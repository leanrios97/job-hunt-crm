"""Write tools. Every write goes through the same serializers and transition functions as
the REST API, so validation and side effects (status-change notes, last_contact_at,
prospect cadence) stay identical. The only delete tool is delete_contact, which, like the
content and resume deletes, refuses to run without `confirm=true`."""

from tracker import prospects
from tracker.services import complete_next_action
from tracker.models import (
    ApplicationEvent,
    Attachment,
    Company,
    Contact,
    JobApplication,
    Prospect,
)
from tracker.serializers import (
    ApplicationEventSerializer,
    CompanySerializer,
    ContactSerializer,
    JobApplicationSerializer,
    ProspectCloseSerializer,
    ProspectConvertSerializer,
    ProspectSerializer,
    ProspectTransitionSerializer,
)

from .registry import (
    ToolError,
    boolean,
    id_list,
    integer,
    number,
    register_tool,
    string,
    two_decimals,
)
from .rows import (
    APPLICATIONS,
    CONTACTS,
    PROSPECTS,
    application_row,
    attachment_row,
    company_row,
    contact_row,
    event_row,
    get,
    payload,
    prospect_row,
    save,
)

DATE = "ISO date, YYYY-MM-DD."


def close_reasons():
    """Reasons a prospect can be closed with; `converted` is only set by convert."""
    return [r for r in Prospect.CloseReason.values if r != Prospect.CloseReason.CONVERTED]


# --- Attachments ------------------------------------------------------------


@register_tool(
    "attach_to_application",
    "Save a file the user sent or uploaded to an application. A file already saved to "
    "another application stays there.",
    {"attachment_id": integer("Attachment id."), "application_id": integer("Application id.")},
    required=["attachment_id", "application_id"],
    writes=True,
)
def attach_to_application(arguments):
    attachment = get(Attachment.objects.visible(), arguments["attachment_id"], "Attachment")
    application = get(APPLICATIONS, arguments["application_id"], "Application")
    if attachment.application_id not in (None, application.id):
        raise ToolError("This file is already saved to another application.")
    attachment.application = application
    attachment.save(update_fields=["application", "updated_at"])
    return attachment_row(attachment)


# --- Companies and contacts -------------------------------------------------

COMPANY_FIELDS = {
    "website": string("Website URL."),
    "industry": string("Industry."),
    "location": string("Location."),
    "notes": string("Free-form notes."),
}


@register_tool(
    "create_company",
    "Create a company. Search first so you do not create a duplicate.",
    {"name": string("Unique company name."), **COMPANY_FIELDS},
    required=["name"],
    writes=True,
)
def create_company(arguments):
    return company_row(save(CompanySerializer(data=payload(arguments))))


@register_tool(
    "update_company",
    "Change some fields of a company. Only send the fields that change.",
    {"id": integer("Company id."), "name": string("Unique company name."), **COMPANY_FIELDS},
    required=["id"],
    writes=True,
)
def update_company(arguments):
    company = get(Company.objects.all(), arguments["id"], "Company")
    return company_row(save(CompanySerializer(company, data=payload(arguments), partial=True)))


CONTACT_FIELDS = {
    "company_id": integer("Company the contact works at, or null for none.", nullable=True),
    "role": string("Exact role or title, as the person writes it."),
    "level": string(
        "Decision-making level: founder, c_level (CEO, CTO...), eng_leader (VP, Head, "
        "Director), tech_lead, recruiter (recruiter, talent, HR) or other; empty when unknown.",
        enum=["", *Contact.Level.values],
    ),
    "email": string("Email address."),
    "phone": string("Phone number."),
    "linkedin_url": string("LinkedIn profile URL."),
    "notes": string("Free-form notes."),
}


@register_tool(
    "create_contact",
    "Create a contact (a recruiter or a decision maker such as a founder, CTO or tech lead), "
    "optionally at a company. Search first so you do not create a duplicate.",
    {"full_name": string("Full name."), **CONTACT_FIELDS},
    required=["full_name"],
    writes=True,
)
def create_contact(arguments):
    return contact_row(save(ContactSerializer(data=payload(arguments))))


@register_tool(
    "update_contact",
    "Change some fields of a contact. Only send the fields that change.",
    {"id": integer("Contact id."), "full_name": string("Full name."), **CONTACT_FIELDS},
    required=["id"],
    writes=True,
)
def update_contact(arguments):
    contact = get(CONTACTS, arguments["id"], "Contact")
    return contact_row(save(ContactSerializer(contact, data=payload(arguments), partial=True)))


@register_tool(
    "delete_contact",
    "Permanently delete a contact. The applications, prospects and timeline events that "
    "referenced them stay, without the contact (the applications and prospects are "
    "reported back). Ask the user to confirm before calling, then send confirm=true.",
    {
        "id": integer("Contact id."),
        "confirm": boolean(
            "Must be true. Deleting cannot be undone: ask the user first and send true only "
            "after they explicitly agree."
        ),
    },
    required=["id", "confirm"],
    writes=True,
)
def delete_contact(arguments):
    if arguments["confirm"] is not True:
        raise ToolError(
            "Deleting needs the user's explicit confirmation: ask them, then call again with "
            "confirm=true."
        )
    contact = get(CONTACTS, arguments["id"], "Contact")
    applications = [
        {"id": a.pk, "position_title": a.position_title, "company": a.company.name}
        for a in contact.applications.select_related("company").order_by("id")
    ]
    prospects_unlinked = [
        {"id": p.pk, "company": p.company.name}
        for p in contact.prospects.select_related("company").order_by("id")
    ]
    full_name = contact.full_name
    contact.delete()
    return {
        "deleted": True,
        "id": arguments["id"],
        "full_name": full_name,
        "applications_unlinked": applications,
        "prospects_unlinked": prospects_unlinked,
    }


# --- Applications -----------------------------------------------------------

APPLICATION_FIELDS = {
    "position_title": string("Position title."),
    "job_url": string("Job posting URL."),
    "status": string("Status key (see list_catalog)."),
    "source": string("Source key (see list_catalog)."),
    "stage_reached": string("Furthest stage reached, a stage key (see list_catalog)."),
    "applied_at": string(f"Date applied, {DATE}", nullable=True),
    "salary_expectation": string("The user's own salary ask, free text."),
    "salary_min": number(
        "Minimum salary the posting offers (up to 2 decimals), or null.", nullable=True
    ),
    "salary_max": number(
        "Maximum salary the posting offers (up to 2 decimals), or null.", nullable=True
    ),
    "salary_currency": string(
        "Currency of the posting's range; required with any amount.",
        enum=["", *JobApplication.Currency.values],
    ),
    "salary_period": string(
        "Period of the posting's range.", enum=["", *JobApplication.SalaryPeriod.values]
    ),
    "work_mode": string("Work mode.", enum=["", *JobApplication.WorkMode.values]),
    "location": string("Job location."),
    "seniority": string("Seniority level.", enum=["", *JobApplication.Seniority.values]),
    "job_description": string("The posting's job description, verbatim."),
    "contact_ids": id_list("Ids of the linked contacts (replaces the current list)."),
    "cv_variant_id": integer("Id of the CV variant sent, or null.", nullable=True),
    "notes": string("Free-form notes."),
    "next_action": string(
        "The next step to take. Set it together with next_action_due; send an empty string "
        "and null to clear both."
    ),
    "next_action_due": string(f"Due date of the next step, {DATE}", nullable=True),
}


AMOUNT_FIELDS = ("salary_min", "salary_max")


def application_payload(arguments):
    """The serializer payload with float amounts rounded to cents, which the field stores."""
    data = payload(arguments)
    for field in AMOUNT_FIELDS:
        if data.get(field) is not None:
            data[field] = two_decimals(data[field])
    return data


@register_tool(
    "create_application",
    "Create a job application for an existing company (find or create the company first). "
    "Omitted status, source and stage take the defaults from Settings.",
    {"company_id": integer("Company id."), **APPLICATION_FIELDS},
    required=["company_id", "position_title"],
    writes=True,
)
def create_application(arguments):
    serializer = JobApplicationSerializer(data=application_payload(arguments), context={})
    return application_row(save(serializer))


@register_tool(
    "update_application",
    "Change some fields of a job application, e.g. its status or next step. Only send the "
    "fields that change. A status change is logged on the timeline automatically.",
    {"id": integer("Application id."), "company_id": integer("Company id."), **APPLICATION_FIELDS},
    required=["id"],
    writes=True,
)
def update_application(arguments):
    app = get(APPLICATIONS, arguments["id"], "Application")
    serializer = JobApplicationSerializer(
        app, data=application_payload(arguments), partial=True, context={}
    )
    return application_row(save(serializer))


@register_tool(
    "add_application_event",
    "Log something that happened on an application's timeline (email, call, interview, "
    "CV sent...). It counts as contact and updates the last contact date.",
    {
        "application_id": integer("Application id."),
        "event_type": string("Event type.", enum=ApplicationEvent.EventType.values),
        "date": string(f"When it happened, {DATE} Defaults to today."),
        "description": string("What happened."),
        "contact_id": integer("Contact involved, if any.", nullable=True),
    },
    required=["application_id", "event_type"],
    writes=True,
)
def add_application_event(arguments):
    event = save(ApplicationEventSerializer(data=payload(arguments, exclude=())))
    return {"application_id": event.application_id, **event_row(event)}


@register_tool(
    "complete_next_action",
    "Mark an application's next step as done: logs it on the timeline and clears it.",
    {"application_id": integer("Application id.")},
    required=["application_id"],
    writes=True,
)
def complete_next_action_tool(arguments):
    app = get(APPLICATIONS, arguments["application_id"], "Application")
    if not app.next_action:
        raise ToolError("This application has no next step to complete.")
    return application_row(complete_next_action(app))


# --- Prospects --------------------------------------------------------------

PROSPECT_FIELDS = {
    "contact_id": integer("Contact being reached out to, or null.", nullable=True),
    "segment": string("Segment.", enum=Prospect.Segment.values),
    "channel": string("Outreach channel.", enum=Prospect.Channel.values),
    "language": string("Message language.", enum=Prospect.Language.values),
    "hook": string("Personalised hook for the message."),
    "message": string("The outreach message."),
    "notes": string("Free-form notes."),
    "next_action": string("Next step; set together with next_action_due."),
    "next_action_due": string(f"Due date of the next step, {DATE}", nullable=True),
}


@register_tool(
    "create_prospect",
    "Create a cold-outreach prospect (a company without a published posting). It starts "
    "as 'researched'; use prospect_transition to move it forward.",
    {"company_id": integer("Company id."), **PROSPECT_FIELDS},
    required=["company_id", "segment", "channel"],
    writes=True,
)
def create_prospect(arguments):
    return prospect_row(save(ProspectSerializer(data=payload(arguments))))


@register_tool(
    "update_prospect",
    "Change the content fields of a prospect (not its status: use prospect_transition).",
    {"id": integer("Prospect id."), "company_id": integer("Company id."), **PROSPECT_FIELDS},
    required=["id"],
    writes=True,
)
def update_prospect(arguments):
    prospect = get(PROSPECTS, arguments["id"], "Prospect")
    return prospect_row(save(ProspectSerializer(prospect, data=payload(arguments), partial=True)))


def _convert(prospect, position_title):
    """prospects.convert() with the same shape as the other transitions."""
    prospects.convert(prospect.pk, position_title)
    prospect.refresh_from_db()


# action -> (transition, serializer of the arguments it takes besides id and action)
PROSPECT_ACTIONS = {
    "mark_sent": (prospects.mark_sent, ProspectTransitionSerializer),
    "follow_up": (prospects.log_follow_up, ProspectTransitionSerializer),
    "reply": (prospects.mark_replied, ProspectTransitionSerializer),
    "call": (prospects.mark_call, ProspectTransitionSerializer),
    "close": (prospects.close, ProspectCloseSerializer),
    "convert": (_convert, ProspectConvertSerializer),
}


@register_tool(
    "prospect_transition",
    "Move a prospect through its outreach cadence: mark_sent (from researched), follow_up "
    "(after sending), reply, call, close (needs close_reason) or convert (creates a job "
    "application; needs position_title). date applies to every action except convert; "
    "it defaults to today and cannot be in the future.",
    {
        "id": integer("Prospect id."),
        "action": string("Transition to apply.", enum=list(PROSPECT_ACTIONS)),
        "date": string(f"When it happened, {DATE}"),
        "close_reason": string("Why it is closed (action close only).", enum=close_reasons()),
        "position_title": string("Position title of the new application (action convert only)."),
    },
    required=["id", "action"],
    writes=True,
)
def prospect_transition(arguments):
    transition, serializer_class = PROSPECT_ACTIONS[arguments["action"]]
    accepted = set(serializer_class().fields)
    given = {k: v for k, v in arguments.items() if k not in ("id", "action")}
    if unexpected := sorted(set(given) - accepted):
        raise ToolError(
            f"{', '.join(unexpected)} does not apply to action {arguments['action']}."
        )
    prospect = get(PROSPECTS, arguments["id"], "Prospect")
    serializer = serializer_class(data=given)
    if not serializer.is_valid():
        raise ToolError(serializer.errors)
    try:
        transition(prospect, **serializer.validated_data)
    except prospects.TransitionError as exc:
        raise ToolError({exc.field: str(exc)}) from exc
    return prospect_row(prospect)
