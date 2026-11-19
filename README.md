# CiteVault - Asynchronous Multi-Format RAG Engine


5. API endpoints I'd implement
For your pipeline app, I'd start with these endpoints:
Method    	Endpoint	                                     Purpose              checklist
POST        /api/accounts/register/                         register user                 [o]
POST        /api/accounts/login/                            login user                    [o]
POST        /api/accounts/logout/                           logout user                   [o]
GET         /api/accounts/profile/                           view profile                 [o]
POST           /api/projects/	                            Create project                [o]
GET	        /api/projects/	                                List user's projects          [o]
GET	      /api/projects/{id}/	                            Project details               [o]
PATCH   	/api/projects/{id}/	                            Update project                [x]
DELETE  	/api/projects/{id}/                         	Delete project                [o]
POST	        /api/projects/{id}/documents/	            Upload document               [o]
GET	        /api/projects/{id}/documents/	                List documents                [o]
DELETE  	/api/projects/{id}/documents/{doc_id}/         	Delete document               [o]
POST    	/api/projects/{id}/chat/	                    Ask questions                 [o]



====================================
You are a front engineer and developer; I make a backend that records users. The user uploads the document and asks a question and gets an answer from the docs. simply a RAG application backend. I give you all the endpoints. You have to write the HTML, CSS, and JS code for those endpoints. i also give you the a python code where you understand which parts are required for each endpoint requests.
here is endpoints: 
----------------------------------------
# CiteVault - Asynchronous Multi-Format RAG Engine


5. API endpoints I'd implement
For your pipeline app, I'd start with these endpoints:
Method    	Endpoint	                                     Purpose              checklist
POST        /api/accounts/register/                         register user                 [o]
POST        /api/accounts/login/                            login user                    [o]
POST        /api/accounts/logout/                           logout user                   [o]
GET         /api/accounts/profile/                           view profile                 [o]
POST           /api/projects/	                            Create project                [o]
GET	        /api/projects/	                                List user's projects          [o]
GET	      /api/projects/{id}/	                            Project details               [o]
PATCH   	/api/projects/{id}/	                            Update project                [x]
DELETE  	/api/projects/{id}/                         	Delete project                [o]
POST	        /api/projects/{id}/documents/	            Upload document               [o]
GET	        /api/projects/{id}/documents/	                List documents                [o]
DELETE  	/api/projects/{id}/documents/{doc_id}/         	Delete document               [o]
POST    	/api/projects/{id}/chat/	                    Ask questions                 [o]
---------------------------------------
here is the python script
-------------------------------------------

# ================================================================================


import requests
from pathlib import Path
import mimetypes

BASE_URL = "http://127.0.0.1:8000"

REGISTER_URL = f"{BASE_URL}/api/accounts/register/"
LOGIN_URL = f"{BASE_URL}/api/accounts/login/"
PROFILE_URL = f"{BASE_URL}/api/accounts/profile/"
PROJECTS_URL = f"{BASE_URL}/api/projects/"

# Test user
USER_DATA = {
    "email": "test1@example.com",
    "username": "testuser_1",
    "password": "testpassword123",
}

PROJECT_DATA = {
    "name": "Test RAG Project",
    "description": "Testing project CRUD and document upload.",
}

UPDATED_PROJECT_DATA = {
    "name": "Updated RAG Project",
    "description": "Project updated using PATCH.",
}

# Add paths to files that actually exist on your computer.
DOCUMENT_PATHS = [
    "sample.txt",
    "sample.pdf",
]

# Set True to permanently delete the project at the end.
DELETE_PROJECT_AT_END = True


def print_response(title, response):
    print(f"\n{'=' * 60}")
    print(title)
    print(f"Status: {response.status_code}")

    try:
        print("Response:", response.json())
    except ValueError:
        print("Response:", response.text)

    print("=" * 60)


def check_response(response, expected_status, title):
    print_response(title, response)

    if response.status_code != expected_status:
        raise AssertionError(
            f"{title}: expected HTTP {expected_status}, " f"got {response.status_code}"
        )


# =========================================================
# AUTHENTICATION
# =========================================================


def register():
    response = requests.post(
        REGISTER_URL,
        json=USER_DATA,
    )

    print_response("REGISTER", response)

    # 400 may mean the test user already exists.
    if response.status_code not in (200, 201, 400):
        response.raise_for_status()


def login():
    response = requests.post(
        LOGIN_URL,
        json={
            "email": USER_DATA["email"],
            "password": USER_DATA["password"],
        },
    )

    check_response(response, 202, "LOGIN")

    data = response.json()
    access_token = data.get("access token")

    if not access_token:
        raise ValueError("Access token not found. Check your login response.")

    return access_token


def get_headers(token):
    return {
        "Authorization": f"Bearer {token}",
    }


def get_profile(headers):
    response = requests.get(
        PROFILE_URL,
        headers=headers,
    )

    check_response(response, 200, "PROFILE")
    return response


# =========================================================
# PROJECT ENDPOINTS
# =========================================================


def create_project(headers):
    response = requests.post(
        PROJECTS_URL,
        json=PROJECT_DATA,
        headers=headers,
    )

    check_response(response, 201, "CREATE PROJECT")

    return response.json()["data"]["id"]


def list_projects(headers):
    response = requests.get(
        PROJECTS_URL,
        headers=headers,
    )

    check_response(response, 200, "LIST PROJECTS")
    return response


def get_project(headers, project_id):
    url = f"{PROJECTS_URL}{project_id}/"

    response = requests.get(
        url,
        headers=headers,
    )

    check_response(response, 200, "GET PROJECT")
    return response


def update_project(headers, project_id):
    url = f"{PROJECTS_URL}{project_id}/"

    response = requests.patch(
        url,
        json=UPDATED_PROJECT_DATA,
        headers=headers,
    )

    check_response(response, 200, "UPDATE PROJECT")
    return response


# =========================================================
# DOCUMENT ENDPOINTS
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
                mimetypes.guess_type(path.name)[0] or "application/octet-stream"
            )

            # Important: use the same multipart key "files"
            # for every uploaded file.
            files.append(("files", (path.name, file_handle, content_type)))

        if not files:
            print("No valid files available for upload.")
            return None

        response = requests.post(
            url,
            headers=headers,
            files=files,
        )

        check_response(response, 201, "UPLOAD MULTIPLE DOCUMENTS")
        return response

    finally:
        for file_handle in opened_files:
            file_handle.close()


def list_documents(headers, project_id):
    url = f"{PROJECTS_URL}{project_id}/documents/"

    response = requests.get(
        url,
        headers=headers,
    )

    check_response(response, 200, "LIST DOCUMENTS")
    return response


def delete_document(headers, project_id, document_id):
    url = f"{PROJECTS_URL}{project_id}" f"/documents/{document_id}/"

    response = requests.delete(
        url,
        headers=headers,
    )

    check_response(response, 200, "DELETE DOCUMENT")
    return response


# =========================================================
# PROJECT DELETE
# =========================================================


def delete_project(headers, project_id):
    url = f"{PROJECTS_URL}{project_id}/"

    response = requests.delete(
        url,
        headers=headers,
    )

    check_response(response, 200, "DELETE PROJECT")
    return response


# =========================================================
# MAIN TEST FLOW
# =========================================================


def main():

    # 1. Register
    register()

    # 2. Login
    token = login()
    headers = get_headers(token)

    # 3. Profile
    get_profile(headers)

    # 4. Create project
    project_id = create_project(headers)
    print("\nCreated project ID:", project_id)

    # 5. List projects
    list_projects(headers)

    # 6. Get project details
    get_project(headers, project_id)

    # 7. Update project
    update_project(headers, project_id)

    # 8. Upload multiple documents
    upload_documents(
        headers,
        project_id,
        DOCUMENT_PATHS,
    )

    # 9. List documents
    documents_response = list_documents(headers, project_id)

    documents = documents_response.json().get("data", [])

    print("\nUploaded document IDs:")
    for document in documents:
        print(document.get("id"), "-", document.get("original_filename"))

    # 10. Delete the first document, if available
    # if documents:
    #     document_id = documents[0]["id"]

    #     delete_document(
    #         headers,
    #         project_id,
    #         document_id,
    #     )

    #     # Verify document deletion
    #     list_documents(headers, project_id)
    # else:
    #     print("\nNo documents found to delete.")

    # 11. Delete project
    # if DELETE_PROJECT_AT_END:
    #     delete_project(headers, project_id)

    print("\nALL TESTS COMPLETED")


if __name__ == "__main__":
    main()