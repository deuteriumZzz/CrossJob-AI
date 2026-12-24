def test_full_description_is_loaded_for_the_chosen_vacancy():
    """В списке только выжимка: без полного текста оценка шла вслепую."""
    from unittest.mock import patch

    import httpx

    from backend.jobs.job import Job
    from backend.platforms.getmatch import client as gm

    job = Job(
        role="Python",
        company="Acme",
        location="",
        link="",
        description="выжимка",
        source="getmatch",
        external_id="7",
        apply_method="getmatch_manual",
    )
    offer = {
        "description": "<p>Пишем на Python</p>",
        "skills_objects": [{"name": "Redis"}],
        "required_years_of_experience": 3,
    }
    request = httpx.Request("GET", "https://getmatch.ru")
    with patch.object(gm, "wait_before_request"), patch.object(
        gm, "perform_reserved_request"
    ) as send:
        send.return_value = httpx.Response(500, request=request)
        gm.GetMatchClient().load_description(job)
        assert job.description == "выжимка"
        send.return_value = httpx.Response(200, json=offer, request=request)
        gm.GetMatchClient().load_description(job)
    assert "Пишем на Python" in job.description
    assert "Redis" in job.description and "3+ лет" in job.description
