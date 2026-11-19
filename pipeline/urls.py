from django.urls import path

from .views import (
    start_or_get_projects,
    get_update_or_delete_project,
    get_or_upload_documents,
    delete_document,
    project_chat,
    get_chat_history
)

urlpatterns = [
    # Projects
    path(
        "projects/",
        start_or_get_projects,
        name="projects",
    ),
    path(
        "projects/<uuid:pk>/",
        get_update_or_delete_project,
        name="project-detail",
    ),
    # Documents
    path(
        "projects/<uuid:pk>/documents/",
        get_or_upload_documents,
        name="project-documents",
    ),
    path(
        "projects/<uuid:pk>/documents/<uuid:doc_id>/",
        delete_document,
        name="delete-document",
    ),
    # Chat
    path(
        "projects/<uuid:pk>/chat/",
        project_chat,
        name="project-chat",
    ),
    path(
        "projects/<uuid:pk>/chat/history/",
        get_chat_history,
        name="chat-history",
    ),
]
