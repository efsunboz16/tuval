import pytest

from app.config import ConfigError, host_key, load_settings, parse_hosts

SECRET = "s" * 32


def test_load_settings():
    s = load_settings({"DIGITIZER_SECRET": SECRET, "DIGITIZER_STORAGE_HOSTS": "localhost:9000"})
    assert s.secret == SECRET.encode()
    assert s.storage_hosts == {"localhost:9000"}
    assert s.concurrency == 1


@pytest.mark.parametrize(
    "env",
    [
        {"DIGITIZER_STORAGE_HOSTS": "localhost:9000"},
        {"DIGITIZER_SECRET": "short", "DIGITIZER_STORAGE_HOSTS": "localhost:9000"},
        {"DIGITIZER_SECRET": SECRET},
        {"DIGITIZER_SECRET": SECRET, "DIGITIZER_STORAGE_HOSTS": " , "},
        {"DIGITIZER_SECRET": SECRET, "DIGITIZER_STORAGE_HOSTS": "x", "DIGITIZER_CONCURRENCY": "0"},
    ],
)
def test_load_settings_refuses_unsafe_settings(env):
    with pytest.raises(ConfigError):
        load_settings(env)


def test_parse_hosts_fills_in_ports():
    hosts = parse_hosts("localhost:9000, Acc.R2.cloudflarestorage.com, http://minio")
    assert hosts == {"localhost:9000", "acc.r2.cloudflarestorage.com:443", "minio:80"}


@pytest.mark.parametrize(
    ("url", "key"),
    [
        ("http://localhost:9000/b/k?X-Amz-Signature=1", "localhost:9000"),
        ("https://acc.r2.cloudflarestorage.com/b/k", "acc.r2.cloudflarestorage.com:443"),
        ("http://user:pw@localhost:9000/b/k", None),
        ("file:///etc/passwd", None),
        ("ftp://localhost:9000/x", None),
        ("http://localhost:99999/x", None),
        ("not a url", None),
    ],
)
def test_host_key(url, key):
    assert host_key(url) == key
