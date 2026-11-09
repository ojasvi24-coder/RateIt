"""
Tests for worker.py. No real network calls anywhere: kagglehub and the `kaggle` package
are never installed or imported for real here -- they're injected into sys.modules as
fakes before any function that lazily imports them runs, and `requests` calls are
monkeypatched too. This mirrors the hard constraint that this coding session must never
call a real Kaggle API/download endpoint.
"""

from __future__ import annotations

import gzip
import json
import sys
import types
from types import SimpleNamespace

import pytest

import worker


# ---------- fakes ----------


class FakeKaggleFile:
    def __init__(self, name: str, total_bytes: int):
        self.name = name
        self.total_bytes = total_bytes


class FakeKaggleApi:
    files_to_return: list[FakeKaggleFile] = []

    def authenticate(self) -> None:
        pass

    def dataset_list_files(self, handle: str):  # noqa: ARG002
        return SimpleNamespace(files=FakeKaggleApi.files_to_return)


@pytest.fixture(autouse=True)
def fake_kaggle_module(monkeypatch):
    fake_pkg = types.ModuleType("kaggle")
    fake_api_mod = types.ModuleType("kaggle.api")
    fake_ext_mod = types.ModuleType("kaggle.api.kaggle_api_extended")
    fake_ext_mod.KaggleApi = FakeKaggleApi
    monkeypatch.setitem(sys.modules, "kaggle", fake_pkg)
    monkeypatch.setitem(sys.modules, "kaggle.api", fake_api_mod)
    monkeypatch.setitem(sys.modules, "kaggle.api.kaggle_api_extended", fake_ext_mod)
    yield


@pytest.fixture
def fake_kagglehub(monkeypatch, tmp_path):
    """Writes a tiny real CSV to tmp_path and makes kagglehub.dataset_download return it,
    instead of ever touching the real Kaggle service."""
    csv_path = tmp_path / "reviews.csv"
    csv_path.write_text(
        "reviews.id,asins,name,categories,reviews.rating,reviews.text,reviews.date\n"
        "r1,B000ASIN1,Widget Pro,Electronics,5,Great widget,2020-01-01\n"
        "r2,B000ASIN2,Widget Mini,Electronics,1,Broke fast,2020-01-02\n"
        "r3,B000ASIN3,Widget Max,Electronics,,,2020-01-03\n",  # blank text -> should be skipped
        encoding="utf-8",
    )

    fake_mod = types.ModuleType("kagglehub")
    fake_mod.dataset_download = lambda handle, path=None, **kw: str(csv_path)  # noqa: ARG005
    monkeypatch.setitem(sys.modules, "kagglehub", fake_mod)
    return csv_path


def test_check_file_size_rejects_oversized_file(monkeypatch):
    FakeKaggleApi.files_to_return = [FakeKaggleFile("big.csv", 10_000_000_000)]
    with pytest.raises(worker.WorkerError, match="over the configured ceiling"):
        worker.check_file_size("handle", "big.csv", max_bytes=1_000)


def test_check_file_size_rejects_missing_file():
    FakeKaggleApi.files_to_return = [FakeKaggleFile("other.csv", 100)]
    with pytest.raises(worker.WorkerError, match="not found"):
        worker.check_file_size("handle", "missing.csv", max_bytes=1_000_000)


def test_check_file_size_accepts_small_file():
    FakeKaggleApi.files_to_return = [FakeKaggleFile("small.csv", 500)]
    size = worker.check_file_size("handle", "small.csv", max_bytes=1_000_000)
    assert size == 500


def test_download_file_resolves_direct_file_path(fake_kagglehub, tmp_path):
    local_path = worker.download_file("handle", "reviews.csv", str(tmp_path))
    assert local_path == str(fake_kagglehub)


def test_open_rows_streams_csv(fake_kagglehub):
    rows = list(worker.open_rows(str(fake_kagglehub)))
    assert len(rows) == 3
    assert rows[0]["name"] == "Widget Pro"


def test_open_rows_handles_gzip(tmp_path):
    path = tmp_path / "reviews.csv.gz"
    with gzip.open(path, "wt", encoding="utf-8") as f:
        f.write("reviews.text\nhello\n")
    rows = list(worker.open_rows(str(path)))
    assert rows == [{"reviews.text": "hello"}]


def test_normalize_row_maps_fields_and_parses_rating():
    raw = {
        "reviews.id": "r1",
        "asins": "B000ASIN1",
        "name": "Widget Pro",
        "categories": "Electronics",
        "reviews.rating": "5",
        "reviews.text": "Great widget",
        "reviews.date": "2020-01-01",
    }
    row = worker.normalize_row(raw, 0, worker.DEFAULT_COLUMN_MAP)
    assert row["text"] == "Great widget"
    assert row["rating"] == 5.0
    assert row["ratingScale"] == 5
    assert row["asin"] == "B000ASIN1"
    assert row["externalReviewId"] == "r1"


def test_normalize_row_skips_blank_text():
    raw = {"reviews.text": "   "}
    assert worker.normalize_row(raw, 0, worker.DEFAULT_COLUMN_MAP) is None


def test_normalize_row_tolerates_bad_rating():
    raw = {"reviews.text": "fine", "reviews.rating": "not-a-number"}
    row = worker.normalize_row(raw, 0, worker.DEFAULT_COLUMN_MAP)
    assert "rating" not in row


def test_normalize_row_splits_image_urls():
    column_map = {**worker.DEFAULT_COLUMN_MAP, "imageUrls": "imageURLs"}
    raw = {"reviews.text": "fine", "imageURLs": "http://a.jpg, http://b.jpg"}
    row = worker.normalize_row(raw, 0, column_map)
    assert row["imageUrls"] == ["http://a.jpg", "http://b.jpg"]


def test_get_resume_offset_parses_response(monkeypatch):
    class FakeResponse:
        def raise_for_status(self):
            pass

        def json(self):
            return {"resumeOffset": 42}

    fake_requests = types.ModuleType("requests")
    fake_requests.get = lambda *a, **kw: FakeResponse()  # noqa: ARG005
    monkeypatch.setitem(sys.modules, "requests", fake_requests)

    offset = worker.get_resume_offset("http://localhost:3000", "token", "reviews.csv")
    assert offset == 42


def test_post_batch_raises_on_http_error(monkeypatch):
    class FakeResponse:
        status_code = 403
        text = "Storage not permitted"

        def json(self):  # pragma: no cover - not reached
            return {}

    fake_requests = types.ModuleType("requests")
    fake_requests.post = lambda *a, **kw: FakeResponse()  # noqa: ARG005
    monkeypatch.setitem(sys.modules, "requests", fake_requests)

    with pytest.raises(worker.WorkerError, match="403"):
        worker.post_batch("http://localhost:3000", "token", "reviews.csv", [], dry_run=True, confirm_large=False)


def test_post_batch_returns_json_on_success(monkeypatch):
    class FakeResponse:
        status_code = 200

        def json(self):
            return {"imported": 1}

    fake_requests = types.ModuleType("requests")
    fake_requests.post = lambda *a, **kw: FakeResponse()  # noqa: ARG005
    monkeypatch.setitem(sys.modules, "requests", fake_requests)

    result = worker.post_batch("http://localhost:3000", "token", "reviews.csv", [], dry_run=True, confirm_large=False)
    assert result == {"imported": 1}


def test_run_import_cleans_up_cache_dir_on_success(monkeypatch, fake_kagglehub, tmp_path):
    FakeKaggleApi.files_to_return = [FakeKaggleFile("reviews.csv", 100)]

    posted_batches = []

    def fake_post(base_url, token, filename, rows, dry_run, confirm_large):  # noqa: ARG001
        posted_batches.append(rows)
        return {"processed": len(rows), "imported": len(rows), "duplicate": 0, "skipped": 0, "failed": 0, "matched": 0}

    monkeypatch.setattr(worker, "post_batch", fake_post)
    monkeypatch.setattr(worker, "get_resume_offset", lambda *a, **kw: 0)

    created_dirs: list[str] = []
    real_mkdtemp = worker.tempfile.mkdtemp

    def tracking_mkdtemp(*a, **kw):
        d = real_mkdtemp(*a, **kw)
        created_dirs.append(d)
        return d

    monkeypatch.setattr(worker.tempfile, "mkdtemp", tracking_mkdtemp)

    args = SimpleNamespace(
        handle="handle",
        file="reviews.csv",
        max_download_bytes=1_000_000,
        limit=10,
        batch_size=10,
        dry_run=True,
        resume=False,
        confirm_large_import=False,
        column_map=None,
        rateit_url="http://localhost:3000",
    )
    monkeypatch.setenv("RATEIT_ADMIN_ACCESS_TOKEN", "token")

    worker.run_import(args)

    assert len(posted_batches) == 1
    assert len(posted_batches[0]) == 2  # third fixture row has blank text, skipped
    assert created_dirs, "mkdtemp should have been called"
    import os

    assert not os.path.exists(created_dirs[0]), "cache dir must be deleted after a successful run"


def test_run_import_cleans_up_cache_dir_on_failure(monkeypatch, fake_kagglehub):
    FakeKaggleApi.files_to_return = [FakeKaggleFile("reviews.csv", 100)]

    def failing_post(*a, **kw):  # noqa: ARG001
        raise worker.WorkerError("simulated failure")

    monkeypatch.setattr(worker, "post_batch", failing_post)
    monkeypatch.setattr(worker, "get_resume_offset", lambda *a, **kw: 0)

    created_dirs: list[str] = []
    real_mkdtemp = worker.tempfile.mkdtemp

    def tracking_mkdtemp(*a, **kw):
        d = real_mkdtemp(*a, **kw)
        created_dirs.append(d)
        return d

    monkeypatch.setattr(worker.tempfile, "mkdtemp", tracking_mkdtemp)

    args = SimpleNamespace(
        handle="handle",
        file="reviews.csv",
        max_download_bytes=1_000_000,
        limit=10,
        batch_size=1,
        dry_run=True,
        resume=False,
        confirm_large_import=False,
        column_map=None,
        rateit_url="http://localhost:3000",
    )
    monkeypatch.setenv("RATEIT_ADMIN_ACCESS_TOKEN", "token")

    with pytest.raises(worker.WorkerError, match="simulated failure"):
        worker.run_import(args)

    import os

    assert created_dirs, "mkdtemp should have been called"
    assert not os.path.exists(created_dirs[0]), "cache dir must be deleted even when the run fails"


def test_run_import_requires_admin_token(monkeypatch):
    monkeypatch.delenv("RATEIT_ADMIN_ACCESS_TOKEN", raising=False)
    args = SimpleNamespace(
        handle="handle", file="reviews.csv", max_download_bytes=1_000_000, limit=10, batch_size=10,
        dry_run=True, resume=False, confirm_large_import=False, column_map=None, rateit_url="http://localhost:3000",
    )
    with pytest.raises(worker.WorkerError, match="RATEIT_ADMIN_ACCESS_TOKEN"):
        worker.run_import(args)


def test_column_map_file_is_loaded(monkeypatch, fake_kagglehub, tmp_path):
    FakeKaggleApi.files_to_return = [FakeKaggleFile("reviews.csv", 100)]
    custom_map = {**worker.DEFAULT_COLUMN_MAP, "text": "reviews.text"}
    map_path = tmp_path / "map.json"
    map_path.write_text(json.dumps(custom_map), encoding="utf-8")

    posted = []
    monkeypatch.setattr(
        worker,
        "post_batch",
        lambda *a, **kw: (posted.append(a), {"processed": 0, "imported": 0, "duplicate": 0, "skipped": 0, "failed": 0, "matched": 0})[1],
    )
    monkeypatch.setattr(worker, "get_resume_offset", lambda *a, **kw: 0)
    monkeypatch.setenv("RATEIT_ADMIN_ACCESS_TOKEN", "token")

    args = SimpleNamespace(
        handle="handle", file="reviews.csv", max_download_bytes=1_000_000, limit=10, batch_size=10,
        dry_run=True, resume=False, confirm_large_import=False, column_map=str(map_path), rateit_url="http://localhost:3000",
    )
    worker.run_import(args)  # should not raise
