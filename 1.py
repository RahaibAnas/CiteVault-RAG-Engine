
import requests
import time
import mimetypes
from pathlib import Path

# =========================================================
# CONFIGURATION
# =========================================================

BASE_URL = "http://127.0.0.1:8000"

REGISTER_URL = f"{BASE_URL}/api/accounts/register/"
LOGIN_URL = f"{BASE_URL}/api/accounts/login/"
PROFILE_URL = f"{BASE_URL}/api/accounts/profile/"
PROJECTS_URL = f"{BASE_URL}/api/projects/"

USER_DATA = {
    "email": "test1@example.com",
    "username": "testuser_1",
    "password": "testpassword123",
}

PROJECT_DATA = {
    "name": "Test RAG Project",
    "description": "Testing project CRUD, document upload and conversational RAG.",
}

UPDATED_PROJECT_DATA = {
    "name": "Updated RAG Project",
    "description": "Project updated using PATCH.",
}

DOCUMENT_PATHS = [
    "sample.txt",
    "sample.pdf",
]

# Chat questions to test conversation memory
CHAT_QUESTIONS = [
    "What are these documents about?",
    "Explain the main points in more detail.",
    "Can you summarize what you just explained?",
]

DELETE_DOCUMENT_AT_END = False
DELETE_PROJECT_AT_END = True

REQUEST_TIMEOUT = 60
PROCESSING_TIMEOUT = 180
POLL_INTERVAL = 5


# =========================================================
# COMMON HELPERS
# =========================================================

def print_response(title, response):
    print(f"\n{'=' * 65}")
    print(title)
    print(f"Status: {response.status_code}")

    try:
        print("Response:", response.json())
    except ValueError:
        print("Response:", response.text)

    print("=" * 65)


def check_response(response, expected_status, title):
    print_response(title, response)

    if response.status_code != expected_status:
        raise AssertionError(
            f"{title}: expected HTTP {expected_status}, "
            f"got {response.status_code}"
        )


def get_data(response):
    """Support APIs that wrap responses inside a data key."""
    result = response.json()
    return result.get("data", result) if isinstance(result, dict) else result


def get_headers(token):
    return {
        "Authorization": f"Bearer {token}",
    }


# =========================================================
# 1. AUTHENTICATION
# =========================================================

def register():
    response = requests.post(
        REGISTER_URL,
        json=USER_DATA,
        timeout=REQUEST_TIMEOUT,
    )

    print_response("REGISTER", response)

    if response.status_code not in (200, 201, 400):
        response.raise_for_status()


def login():
    response = requests.post(
        LOGIN_URL,
        json={
            "email": USER_DATA["email"],
            "password": USER_DATA["password"],
        },
        timeout=REQUEST_TIMEOUT,
    )

    check_response(response, 202, "LOGIN")

    data = response.json()
    token = data.get("access token")

    if not token:
        raise ValueError("Access token not found in login response.")

    return token


def get_profile(headers):
    response = requests.get(
        PROFILE_URL,
        headers=headers,
        timeout=REQUEST_TIMEOUT,
    )

    check_response(response, 200, "GET PROFILE")
    return response


# =========================================================
# 2. PROJECT ENDPOINTS
# =========================================================

def create_project(headers):
    response = requests.post(
        PROJECTS_URL,
        json=PROJECT_DATA,
        headers=headers,
        timeout=REQUEST_TIMEOUT,
    )

    check_response(response, 201, "CREATE PROJECT")

    data = get_data(response)
    project_id = data["id"]

    print("\nProject ID:", project_id)
    return project_id


def list_projects(headers):
    response = requests.get(
        PROJECTS_URL,
        headers=headers,
        timeout=REQUEST_TIMEOUT,
    )

    check_response(response, 200, "LIST PROJECTS")
    return response


def get_project(headers, project_id):
    response = requests.get(
        f"{PROJECTS_URL}{project_id}/",
        headers=headers,
        timeout=REQUEST_TIMEOUT,
    )

    check_response(response, 200, "GET PROJECT")
    return response


def update_project(headers, project_id):
    response = requests.patch(
        f"{PROJECTS_URL}{project_id}/",
        json=UPDATED_PROJECT_DATA,
        headers=headers,
        timeout=REQUEST_TIMEOUT,
    )

    check_response(response, 200, "UPDATE PROJECT")
    return response


# =========================================================
# 3. DOCUMENT ENDPOINTS
# =========================================================

def upload_documents(headers, project_id, file_paths):
    url = f"{PROJECTS_URL}{project_id}/documents/"

    opened_files = []
    files = []

    try:
        for file_path in file_paths:
            path = Path(file_path)

            if not path.is_file():
                print(f"Skipping missing file: {path}")
                continue

            file_handle = path.open("rb")
            opened_files.append(file_handle)

            content_type = (
                mimetypes.guess_type(path.name)[0]
                or "application/octet-stream"
            )

            files.append(
                ("files", (path.name, file_handle, content_type))
            )

        if not files:
            print("No valid documents found for upload.")
            return None

        response = requests.post(
            url,
            headers=headers,
            files=files,
            timeout=REQUEST_TIMEOUT,
        )

        check_response(response, 201, "UPLOAD DOCUMENTS")
        return response

    finally:
        for file_handle in opened_files:
            file_handle.close()


def list_documents(headers, project_id):
    response = requests.get(
        f"{PROJECTS_URL}{project_id}/documents/",
        headers=headers,
        timeout=REQUEST_TIMEOUT,
    )

    check_response(response, 200, "LIST DOCUMENTS")
    return response


def wait_for_documents(headers, project_id):
    """Wait until uploaded documents finish Celery processing."""

    start_time = time.time()

    while time.time() - start_time < PROCESSING_TIMEOUT:
        response = list_documents(headers, project_id)
        documents = get_data(response)

        if not documents:
            raise AssertionError("No documents found in the project.")

        statuses = [
            document.get("status")
            for document in documents
        ]

        print("\nDocument processing statuses:", statuses)

        if all(status == "COMPLETED" for status in statuses):
            print("\nAll documents processed successfully.")
            return documents

        if any(status == "FAILED" for status in statuses):
            raise AssertionError(
                "At least one document failed processing."
            )

        time.sleep(POLL_INTERVAL)

    raise TimeoutError("Document processing timed out.")


def delete_document(headers, project_id, document_id):
    response = requests.delete(
        f"{PROJECTS_URL}{project_id}/documents/{document_id}/",
        headers=headers,
        timeout=REQUEST_TIMEOUT,
    )

    check_response(response, 200, "DELETE DOCUMENT")
    return response


# =========================================================
# 4. CHAT ENDPOINTS
# =========================================================

def send_chat_message(headers, project_id, question):
    response = requests.post(
        f"{PROJECTS_URL}{project_id}/chat/",
        json={
            "question": question,
        },
        headers=headers,
        timeout=REQUEST_TIMEOUT,
    )

    check_response(response, 200, "SEND CHAT MESSAGE")

    data = get_data(response)

    print("\nQUESTION:")
    print(question)

    print("\nANSWER:")
    print(data.get("answer"))

    print("\nSOURCES:")
    print(data.get("sources", []))

    return data


def test_conversational_chat(headers, project_id):
    print("\n\nTESTING CONVERSATIONAL CHAT")

    answers = []

    for question in CHAT_QUESTIONS:
        result = send_chat_message(
            headers,
            project_id,
            question,
        )

        answer = result.get("answer")

        if not answer:
            raise AssertionError(
                "Chat endpoint returned an empty answer."
            )

        answers.append(answer)

    print("\nConversational chat test completed.")
    return answers


def get_chat_history(headers, project_id):
    response = requests.get(
        f"{PROJECTS_URL}{project_id}/chat/history/",
        headers=headers,
        timeout=REQUEST_TIMEOUT,
    )

    check_response(response, 200, "GET CHAT HISTORY")

    history = get_data(response)

    print("\nCHAT HISTORY:")

    for message in history:
        print(
            f"\n[{message.get('role', '').upper()}] "
            f"{message.get('content')}"
        )

    return history


# =========================================================
# 5. DELETE PROJECT
# =========================================================

def delete_project(headers, project_id):
    response = requests.delete(
        f"{PROJECTS_URL}{project_id}/",
        headers=headers,
        timeout=REQUEST_TIMEOUT,
    )

    check_response(response, 200, "DELETE PROJECT")
    return response


# =========================================================
# MAIN TEST FLOW
# =========================================================

def main():

    project_id = None

    try:
        # 1. Register
        register()

        # 2. Login
        token = login()
        headers = get_headers(token)

        # 3. Profile
        get_profile(headers)

        # 4. Create project
        project_id = create_project(headers)

        # 5. List projects
        list_projects(headers)

        # 6. Get project
        get_project(headers, project_id)

        # 7. Update project
        update_project(headers, project_id)

        # 8. Upload documents
        upload_documents(
            headers,
            project_id,
            DOCUMENT_PATHS,
        )

        # 9. Wait for Celery document processing
        documents = wait_for_documents(
            headers,
            project_id,
        )

        # 10. Test conversational chat
        test_conversational_chat(
            headers,
            project_id,
        )

        # 11. Retrieve chat history
        history = get_chat_history(
            headers,
            project_id,
        )

        if len(history) < len(CHAT_QUESTIONS) * 2:
            raise AssertionError(
                "Chat history does not contain all user and assistant messages."
            )

        # 12. Optional document deletion
        if DELETE_DOCUMENT_AT_END and documents:
            document_id = documents[0]["id"]

            delete_document(
                headers,
                project_id,
                document_id,
            )

            list_documents(headers, project_id)

        print("\nALL API TESTS PASSED")

    finally:
        # 13. Optional project deletion
        if DELETE_PROJECT_AT_END and project_id:
            try:
                delete_project(headers, project_id)
            except Exception as error:
                print("\nProject cleanup failed:", error)


if __name__ == "__main__":
    main()
