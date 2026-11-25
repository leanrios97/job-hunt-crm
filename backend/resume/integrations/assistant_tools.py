"""Assistant tools for the resume module (the adapter to `assistant.tools`).

Same conventions as the CRM and content tools: every write goes through the same serializers
as the REST API (so validation is identical) and errors come back as `ToolError`s the model can
act on. Imported by `assistant/tools/__init__.py`.

The profile is a singleton (pk=1), so it only has get/update tools. Its sections (experiences,
education, skills, projects) and the CV variants have full CRUD. Like the content tools, each
delete refuses to run without `confirm=true`, and its result reports the side effects: the CV
variants a section is removed from, or the job applications a CV variant is unlinked from.

The profile interviewer (`interview/tools.py`) keeps its own registry; nothing here goes there.
"""

from django.db.models import Max, Q

from assistant.tools.registry import ToolError, boolean, id_list, integer, register_tool, string
from assistant.tools.rows import DEFAULT_LIMIT, MAX_LIMIT, get, page

from .. import repositories
from ..models import CVVariant, Education, Experience, Profile, Project, Skill
from ..serializers import (
    CVVariantSerializer,
    EducationSerializer,
    ExperienceSerializer,
    ProfileBasicsSerializer,
    ProfileSerializer,
    ProjectSerializer,
    SkillSerializer,
    render_cv,
)

DATE = "ISO date, YYYY-MM-DD."
LIMIT = integer(f"Maximum number of results (default {DEFAULT_LIMIT}, at most {MAX_LIMIT}).")
ORDER = integer("Position in the section (lower comes first). Defaults to the end on create.")

CONFIRM = boolean(
    "Must be true. Deleting cannot be undone: ask the user first and send true only after "
    "they explicitly agree."
)


def _valid(serializer):
    if not serializer.is_valid():
        raise ToolError(serializer.errors)
    return serializer


def _require_confirmation(arguments):
    if arguments["confirm"] is not True:
        raise ToolError(
            "Deleting needs the user's explicit confirmation: ask them, then call again with confirm=true."
        )


def _brief(variant):
    return {"id": variant.pk, "name": variant.name}


# --- Profile --------------------------------------------------------------------

PROFILE_FIELDS = {
    "full_name": string("Full name."),
    "headline": string("One-line professional headline, e.g. Backend Engineer."),
    "email": string("Contact email."),
    "phone": string("Phone number."),
    "location": string("City / country."),
    "linkedin_url": string("LinkedIn profile URL."),
    "github_url": string("GitHub profile URL."),
    "portfolio_url": string("Portfolio or personal site URL."),
    "summary": string("Master professional summary (a CV variant can override it)."),
}


@register_tool(
    "get_resume_profile",
    "Read the user's profile (the master CV): basics, experiences, education, skills and "
    "projects (each with its id and order) and the list of CV variants. Call this for "
    "\"my profile\" or \"my CV\" requests.",
)
def get_resume_profile(arguments):
    return {
        **ProfileSerializer(repositories.load_profile()).data,
        "cv_variants": [_brief(v) for v in repositories.all_variants()],
    }


@register_tool(
    "update_resume_profile",
    "Change some basic fields of the profile (name, headline, contact details, links, "
    "summary). Only send the fields that change.",
    PROFILE_FIELDS,
    writes=True,
)
def update_resume_profile(arguments):
    serializer = _valid(ProfileBasicsSerializer(repositories.load_profile(), data=arguments, partial=True))
    return ProfileBasicsSerializer(serializer.save()).data


# --- Sections -------------------------------------------------------------------

SECTION_FIELDS = {
    "experience": {
        "company": string("Company name."),
        "role": string("Job title."),
        "location": string("Where the job was."),
        "start_date": string(f"Start date, {DATE}"),
        "end_date": string(f"End date, {DATE} Null while it is the current job.", nullable=True),
        "description": string("What the role was about."),
        "highlights": string("Achievements, one per line."),
        "employment_type": string(
            "employee (on payroll, the default) or freelance (contract work for a client).",
            enum=Experience.EmploymentType.values,
        ),
        "order": ORDER,
    },
    "education": {
        "institution": string("School or university."),
        "degree": string("Degree or title."),
        "start_date": string(f"Start date, {DATE}", nullable=True),
        "end_date": string(f"End date, {DATE}", nullable=True),
        "order": ORDER,
    },
    "skill": {
        "name": string("Skill name, e.g. Python."),
        "category": string("Group the CV shows it under, e.g. Backend."),
        "level": string("Level, e.g. Advanced."),
        "order": ORDER,
    },
    "project": {
        "name": string("Project name."),
        "description": string("What it is and does."),
        "url": string("Project URL."),
        "tech": string("Technologies used, comma separated."),
        "experience": integer(
            "Id of the experience (job or freelance work) it was built in. Null for a personal "
            "project.",
            nullable=True,
        ),
        "order": ORDER,
    },
}

# key -> (plural, model, serializer, label, required on create, text search fields, the
# CVVariant relation that selects it or None)
SECTIONS = {
    "experience": (
        "experiences", Experience, ExperienceSerializer, "experience",
        ["company", "role", "start_date"], ("company", "role", "description"), "experiences",
    ),
    "education": (
        "education", Education, EducationSerializer, "education entry",
        ["institution", "degree"], ("institution", "degree"), None,
    ),
    "skill": (
        "skills", Skill, SkillSerializer, "skill", ["name"], ("name", "category", "level"), "skills",
    ),
    "project": (
        "projects", Project, ProjectSerializer, "portfolio project",
        ["name"], ("name", "description", "tech"), "projects",
    ),
}


def _section_queryset(model):
    # Sections always belong to the singleton profile (same scoping as the REST viewsets).
    return repositories.section_queryset(model)


def _register_section(key, plural, model, serializer_class, label, required, search, variant_field):
    fields = SECTION_FIELDS[key]
    title = label.capitalize()
    selection_note = " CV variants that selected it lose it (reported back)." if variant_field else ""

    @register_tool(
        f"list_profile_{plural}",
        f"List the {plural} of the user's profile in CV order, with their ids.",
        {"text": string(f"Matches {', '.join(search)}."), "limit": LIMIT},
    )
    def list_rows(arguments):
        queryset = _section_queryset(model)
        if text := arguments.get("text"):
            condition = Q()
            for field in search:
                condition |= Q(**{f"{field}__icontains": text})
            queryset = queryset.filter(condition)
        return page(queryset, arguments, lambda row: serializer_class(row).data)

    @register_tool(
        f"create_profile_{key}",
        f"Add a {label} to the user's profile. Without order it goes at the end of the section.",
        fields,
        required=required,
        writes=True,
    )
    def create(arguments):
        serializer = _valid(serializer_class(data=arguments))
        profile = repositories.load_profile()
        extra = {"profile": profile}
        if "order" not in arguments:
            extra["order"] = repositories.next_section_order(model, profile)
        return serializer_class(serializer.save(**extra)).data

    @register_tool(
        f"update_profile_{key}",
        f"Change some fields of a {label} of the profile, e.g. its order. Only send the fields "
        "that change.",
        {"id": integer(f"{title} id."), **fields},
        required=["id"],
        writes=True,
    )
    def update(arguments):
        row = get(_section_queryset(model), arguments["id"], title)
        data = {k: v for k, v in arguments.items() if k != "id"}
        serializer = _valid(serializer_class(row, data=data, partial=True))
        return serializer_class(serializer.save()).data

    @register_tool(
        f"delete_profile_{key}",
        f"Permanently delete a {label} from the profile.{selection_note} Ask the user to "
        "confirm before calling, then send confirm=true.",
        {"id": integer(f"{title} id."), "confirm": CONFIRM},
        required=["id", "confirm"],
        writes=True,
    )
    def delete(arguments):
        _require_confirmation(arguments)
        row = get(_section_queryset(model), arguments["id"], title)
        result = {"deleted": True, "id": arguments["id"], "name": str(row)}
        if variant_field:
            variants = list(row.cv_variants.all())
            row.delete()
            result["removed_from_cv_variants"] = [_brief(v) for v in variants]
            # An empty selection means "include every row", so those variants now show all.
            result["cv_variants_now_including_all"] = [
                _brief(v) for v in variants if not getattr(v, variant_field).exists()
            ]
        else:
            row.delete()
        return result


for _key, _spec in SECTIONS.items():
    _register_section(_key, *_spec)


# --- CV variants ----------------------------------------------------------------

VARIANTS = repositories.variant_queryset()

# Tool inputs name the selections `<thing>_ids`; the serializer calls them `<things>`.
SELECTIONS = {"experience_ids": "experiences", "skill_ids": "skills", "project_ids": "projects"}

VARIANT_FIELDS = {
    "name": string("Variant name, e.g. Backend CV (EN)."),
    "target_role": string("Role this CV targets."),
    "custom_summary": string("Summary that replaces the profile summary in this CV; empty uses the profile's."),
    "language": string("Language of the CV.", enum=CVVariant.Language.values),
    "notes": string("Private notes."),
    **{
        name: id_list(
            f"Ids of the profile {plural} this CV includes. An empty list includes all of them."
        )
        for name, plural in SELECTIONS.items()
    },
}


def variant_row(variant):
    data = CVVariantSerializer(variant).data
    for name, field in SELECTIONS.items():
        data[name] = data.pop(field)
    return {**data, "language_label": variant.get_language_display()}


def _variant_payload(arguments):
    return {SELECTIONS.get(k, k): v for k, v in arguments.items() if k != "id"}


@register_tool(
    "list_cv_variants",
    "List the CV variants (tailored versions of the profile), with their ids and how many "
    "applications use each.",
    {
        "text": string("Matches name, target role or notes."),
        "language": string("Language of the CV.", enum=CVVariant.Language.values),
        "limit": LIMIT,
    },
)
def list_cv_variants(arguments):
    queryset = VARIANTS
    if text := arguments.get("text"):
        queryset = queryset.filter(
            Q(name__icontains=text) | Q(target_role__icontains=text) | Q(notes__icontains=text)
        )
    if language := arguments.get("language"):
        queryset = queryset.filter(language=language)
    return page(queryset, arguments, variant_row)


@register_tool(
    "get_cv_variant",
    "Read one CV variant: its settings, the selected section ids and the resolved CV "
    "(summary, experiences, education, skills and projects exactly as this CV shows them).",
    {"id": integer("CV variant id.")},
    required=["id"],
)
def get_cv_variant(arguments):
    variant = get(VARIANTS, arguments["id"], "CV variant")
    resolved = render_cv(variant)
    resolved.pop("variant", None)
    return {**variant_row(variant), "resolved": resolved}


@register_tool(
    "create_cv_variant",
    "Create a CV variant: a tailored version of the profile with its own summary and a "
    "selection of experiences, skills and projects (empty selections include everything; "
    "education is always included).",
    VARIANT_FIELDS,
    required=["name"],
    writes=True,
)
def create_cv_variant(arguments):
    serializer = _valid(CVVariantSerializer(data=_variant_payload(arguments)))
    return variant_row(serializer.save())


@register_tool(
    "update_cv_variant",
    "Change some fields of a CV variant. Only send the fields that change: omit a selection to "
    "leave it unchanged. A selection list replaces the whole selection, and an empty list "
    "resets it to include everything (the result's selections_reset_to_all names those).",
    {"id": integer("CV variant id."), **VARIANT_FIELDS},
    required=["id"],
    writes=True,
)
def update_cv_variant(arguments):
    variant = get(VARIANTS, arguments["id"], "CV variant")
    # An empty list on a curated selection silently turns it into "everything": flag it so
    # the model can tell the user.
    reset = [
        field for name, field in SELECTIONS.items()
        if arguments.get(name) == [] and getattr(variant, field).exists()
    ]
    serializer = _valid(CVVariantSerializer(variant, data=_variant_payload(arguments), partial=True))
    row = variant_row(serializer.save())
    if reset:
        row["selections_reset_to_all"] = reset
    return row


@register_tool(
    "delete_cv_variant",
    "Permanently delete a CV variant. The job applications that used it stay, without a CV "
    "(they are reported back). Ask the user to confirm before calling, then send confirm=true.",
    {"id": integer("CV variant id."), "confirm": CONFIRM},
    required=["id", "confirm"],
    writes=True,
)
def delete_cv_variant(arguments):
    _require_confirmation(arguments)
    variant = get(VARIANTS, arguments["id"], "CV variant")
    unlinked = [
        {"id": app.pk, "position_title": app.position_title, "company": app.company.name}
        for app in variant.applications.select_related("company").order_by("id")
    ]
    name = variant.name
    variant.delete()
    return {"deleted": True, "id": arguments["id"], "name": name, "applications_unlinked": unlinked}
