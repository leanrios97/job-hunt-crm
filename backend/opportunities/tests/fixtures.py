"""Get on Board responses shaped like the real /api/v0/search/jobs payload (JSON:API, with
company, tags, seniority and location relationships expanded)."""

import copy
import time

SENIORITIES = {
    "no_experience": ("1", "Sin experiencia"),
    "junior": ("2", "Junior"),
    "semi_senior": ("3", "Semi Senior"),
    "senior": ("4", "Senior"),
    "expert": ("5", "Expert"),
}

# A posting published two days ago: recent enough for the fetch recency window, at import time.
PUBLISHED_AT = int(time.time()) - 2 * 24 * 3600

BASE = {
    "id": "senior-python-developer-acme-remote",
    "type": "job",
    "attributes": {
        "title": "Senior Python Developer",
        "description_headline": "Requerimientos del cargo",
        "description": "<ul><li>5+ años con Python y Django.</li><li>Experiencia con PostgreSQL &amp; Docker.</li></ul>",
        "projects": "<p>Somos <strong>Acme</strong>, una fintech regional.</p>",
        "functions_headline": "Funciones del cargo",
        "functions": "<p>Diseñar APIs.</p><p>Revisar código.</p>",
        "benefits_headline": "",
        "benefits": "",
        "desirable_headline": "Opcionales",
        "desirable": "<p>React es un plus.</p>",
        "remote": True,
        "remote_modality": "fully_remote",
        "remote_zone": None,
        "countries": ["Remote"],
        "lang": "es",
        "category_name": "Programming",
        "perks": ["remote_full"],
        "min_salary": 3000,
        "max_salary": 4000,
        "published_at": PUBLISHED_AT,
        "response_time_in_days": {"min": None, "max": None},
        "applications_count": 12,
        "location_regions": {"data": []},
        "location_tenants": {"data": []},
        "location_cities": {"data": []},
        "modality": {"data": {"id": "1", "type": "modality", "attributes": {"name": "Full time", "locale_key": "full_time"}}},
        "seniority": {"data": {"id": "4", "type": "seniority", "attributes": {"name": "Senior", "locale_key": "senior"}}},
        "tags": {
            "data": [
                {"id": "python", "type": "tag", "attributes": {"name": "Python", "keywords": ""}},
                {"id": "django", "type": "tag", "attributes": {"name": "Django", "keywords": ""}},
            ]
        },
        "company": {"data": {"id": "acme", "type": "company", "attributes": {"name": "Acme", "country": "CL"}}},
    },
    "links": {"public_url": "https://www.getonbrd.com/jobs/senior-python-developer-acme-remote"},
}


def job(job_id=None, **attributes):
    """A job payload; keyword arguments replace attributes. Shortcuts: `seniority`
    (a locale key or None), `tags` (names), `company` (a name or None), `tenants`
    (country slugs), `regions` (region slugs), `cities` ([(name, country)])."""
    data = copy.deepcopy(BASE)
    if job_id:
        data["id"] = job_id
        data["links"]["public_url"] = f"https://www.getonbrd.com/jobs/{job_id}"
    attrs = data["attributes"]
    if "seniority" in attributes:
        key = attributes.pop("seniority")
        attrs["seniority"] = (
            {"data": None}
            if key is None
            else {"data": {"id": SENIORITIES[key][0], "type": "seniority",
                           "attributes": {"name": SENIORITIES[key][1], "locale_key": key}}}
        )
    if "tags" in attributes:
        names = attributes.pop("tags")
        attrs["tags"] = {"data": [{"id": n.lower(), "type": "tag", "attributes": {"name": n}} for n in names]}
    if "company" in attributes:
        name = attributes.pop("company")
        attrs["company"] = {"data": None if name is None else {"id": "c", "type": "company", "attributes": {"name": name}}}
    if "tenants" in attributes:
        attrs["location_tenants"] = {
            "data": [{"id": s, "type": "country", "attributes": {"name": s.replace("_", " ").title()}} for s in attributes.pop("tenants")]
        }
    if "regions" in attributes:
        attrs["location_regions"] = {
            "data": [{"id": s, "type": "region", "attributes": {"name": s.replace("_", " ").title()}} for s in attributes.pop("regions")]
        }
    if "cities" in attributes:
        attrs["location_cities"] = {
            "data": [
                {"id": str(i), "type": "tenant_city", "attributes": {"name": name, "country": country}}
                for i, (name, country) in enumerate(attributes.pop("cities"), start=1)
            ]
        }
    attrs.update(attributes)
    return data


def page(jobs, number=1, total_pages=1, per_page=50):
    return {"data": jobs, "meta": {"page": number, "per_page": per_page, "total_pages": total_pages}}
