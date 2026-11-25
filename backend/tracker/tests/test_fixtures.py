import pytest
from django.core.management import call_command

from tracker.models import ApplicationEvent, Company, Contact, JobApplication

pytestmark = pytest.mark.django_db


def test_demo_fixture_loads_crm_sample():
    call_command("loaddata", "demo", verbosity=0)
    assert Company.objects.count() == 3
    assert Contact.objects.count() == 3
    assert JobApplication.objects.count() == 4
    assert len(set(JobApplication.objects.values_list("status", flat=True))) == 4
    assert ApplicationEvent.objects.exists()
