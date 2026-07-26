import pytest
import requests
import time
import subprocess
import os

@pytest.fixture(scope="module")
def worker_process():
    # Start the worker
    proc = subprocess.Popen(["python", "desktop_worker.py"])
    # Give it time to start
    time.sleep(2)
    yield
    proc.terminate()
    proc.wait()

def test_health(worker_process):
    response = requests.get("http://localhost:8766/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}

def test_screenshot(worker_process):
    response = requests.post("http://localhost:8766/screenshot")
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    assert "image_base64" in data
    assert len(data["image_base64"]) > 100

def test_open_app_and_type(worker_process):
    if os.name != 'nt':
        pytest.skip("open-app mock is Windows only in this test")
    
    # Open notepad
    res1 = requests.post("http://localhost:8766/open-app", json={"name": "notepad"})
    assert res1.status_code == 200
    assert res1.json()["success"] is True
    
    time.sleep(1) # wait for notepad to become active
    
    # Type something
    res2 = requests.post("http://localhost:8766/type", json={"text": "Test automation"})
    assert res2.status_code == 200
    assert res2.json()["success"] is True
    
    # Clean up notepad (Windows specific)
    os.system("taskkill /f /im notepad.exe >nul 2>&1")
