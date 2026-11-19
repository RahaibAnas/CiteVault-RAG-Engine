from pathlib import Path
import shutil

from django.conf import settings
from django.core.files.storage import default_storage
from django.db import transaction
from django.shortcuts import get_object_or_404

from rest_framework import status
from rest_framework.decorators import (
    api_view,
    permission_classes,
    parser_classes,
)
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import Project, Document,ChatMessage
from .serializers import ProjectSerializer, DocumentSerializer,ChatRequestSerializer
from .services import load_documents_and_store_vectors,delete_vector,ask_project_question

# =========================================================
# PROJECT LIST + CREATE
# GET  /api/projects/
# POST /api/projects/
# =========================================================


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def start_or_get_projects(request):

    if request.method == "POST":
        serializer = ProjectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        with transaction.atomic():
            project = serializer.save(user=request.user)

            project_path = (
                Path(settings.BASE_DIR)
                / "user_projects"
                / f"user_{request.user.id}"
                / f"project_{project.id}"
                / "documents"
            )

            transaction.on_commit(
                lambda: project_path.mkdir(parents=True, exist_ok=True)
            )

        return Response(
            {
                "success": True,
                "message": "Project created successfully",
                "data": ProjectSerializer(project).data,
            },
            status=status.HTTP_201_CREATED,
        )

    # GET
    projects = Project.objects.filter(user=request.user).order_by("-created_at")
    serializer = ProjectSerializer(projects, many=True)

    return Response(
        {"success": True, "data": serializer.data},
        status=status.HTTP_200_OK,
    )


# =========================================================
# PROJECT DETAIL + UPDATE + DELETE
# GET    /api/projects/{id}/
# PATCH  /api/projects/{id}/
# DELETE /api/projects/{id}/
# =========================================================


@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def get_update_or_delete_project(request, pk):

    project = get_object_or_404(
        Project,
        user=request.user,
        id=pk,
    )

    # GET
    if request.method == "GET":
        serializer = ProjectSerializer(project)

        return Response(
            {"success": True, "data": serializer.data},
            status=status.HTTP_200_OK,
        )

    # PATCH
    if request.method == "PATCH":
        serializer = ProjectSerializer(
            project,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()

        return Response(
            {
                "success": True,
                "message": "Project updated successfully",
                "data": serializer.data,
            },
            status=status.HTTP_200_OK,
        )

    # DELETE
    if request.method == "DELETE":
        project_path = (
            Path(settings.BASE_DIR)
            / "user_projects"
            / f"user_{request.user.id}"
            / f"project_{project.id}"
        )

        with transaction.atomic():
            project.delete()

            transaction.on_commit(
                lambda: shutil.rmtree(project_path, ignore_errors=True)
            )

        return Response(
            {
                "success": True,
                "message": "Project deleted successfully",
            },
            status=status.HTTP_200_OK,
        )


# =========================================================
# MULTIPLE DOCUMENT UPLOAD
# POST /api/projects/{id}/documents/
# =========================================================


def upload_documents(request, pk):

    project = get_object_or_404(
        Project,
        user=request.user,
        id=pk,
    )

    uploaded_files = request.FILES.getlist("files") or request.FILES.getlist("file")

    if not uploaded_files:
        return Response(
            {
                "success": False,
                "message": "No files provided",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    serializers = []
    errors = []

    # Validate all files before saving any.
    for uploaded_file in uploaded_files:

        serializer = DocumentSerializer(
            data={
                "original_filename": uploaded_file.name,
                "file": uploaded_file,
                "mime_type": uploaded_file.content_type or "",
            }
        )

        if serializer.is_valid():
            serializers.append(serializer)
        else:
            errors.append(
                {
                    "filename": uploaded_file.name,
                    "errors": serializer.errors,
                }
            )

    if errors:
        return Response(
            {
                "success": False,
                "message": "File validation failed",
                "errors": errors,
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    documents = []
    document_ids = []
    saved_file_names = []

    try:

        with transaction.atomic():

            for serializer in serializers:

                document = serializer.save(project=project)

                documents.append(document)
                document_ids.append(str(document.id))

                if document.file:
                    saved_file_names.append(document.file.name)

            # Queue embedding only after the DB transaction commits.
            transaction.on_commit(
                lambda ids=document_ids.copy(): load_documents_and_store_vectors.delay(
                    ids
                )
            )

    except Exception:

        # Clean up stored files if saving the batch fails.
        for file_name in saved_file_names:
            default_storage.delete(file_name)

        raise

    return Response(
        {
            "success": True,
            "message": (
                f"{len(documents)} documents uploaded successfully. "
                "Processing has been queued."
            ),
            "data": DocumentSerializer(
                documents,
                many=True,
            ).data,
        },
        status=status.HTTP_201_CREATED,
    )


# =========================================================
# DOCUMENT LIST
# GET /api/projects/{id}/documents/
# =========================================================

def get_documents(request, pk):

    project = get_object_or_404(
        Project,
        user=request.user,
        id=pk,
    )

    documents = Document.objects.filter(project=project).order_by("-uploaded_at")

    serializer = DocumentSerializer(documents, many=True)

    return Response(
        {
            "success": True,
            "count": documents.count(),
            "data": serializer.data,
        },
        status=status.HTTP_200_OK,
    )


# ===========================================

@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
@parser_classes([MultiPartParser, FormParser])
def get_or_upload_documents(request, pk):
    if request.method == "GET":
        return get_documents(request, pk)

    return upload_documents(request, pk)

# =========================================================
# DOCUMENT DELETE
# DELETE /api/projects/{id}/documents/{doc_id}/
# =========================================================


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def delete_document(request, pk, doc_id):

    project = get_object_or_404(
        Project,
        user=request.user,
        id=pk,
    )

    document = get_object_or_404(
        Document,
        project=project,
        id=doc_id,
    )

    file_name = document.file.name if document.file else None

    with transaction.atomic():

        document.delete()

        def cleanup():

            # Queue vector deletion.
            delete_vector.delay(
                str(project.id),
                str(doc_id),
            )

            # Delete the original uploaded file.
            if file_name:
                default_storage.delete(file_name)

        transaction.on_commit(cleanup)

    return Response(
        {
            "success": True,
            "message": "Document deleted successfully. Vector cleanup queued.",
        },
        status=status.HTTP_200_OK,
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def project_chat(request, pk):
    # Only access projects owned by the logged-in user
    project = get_object_or_404(
        Project,
        id=pk,
        user=request.user,
    )

    question = request.data.get("question", "").strip()

    if not question:
        return Response(
            {"error": "Question is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Ensure the project has processed documents
    has_completed_documents = Document.objects.filter(
        project=project,
        status=Document.ProcessingStatus.COMPLETED,
    ).exists()

    if not has_completed_documents:
        return Response(
            {"error": "This project has no processed documents yet."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Load the latest 10 messages, in chronological order
    recent_messages = list(
        ChatMessage.objects.filter(project=project)
        .order_by("-created_at")[:10]
        .values("role", "content")
    )[::-1]

    # Save the user's message
    ChatMessage.objects.create(
        project=project,
        role=ChatMessage.Role.USER,
        content=question,
    )

    try:
        result = ask_project_question(
            project=project,
            question=question,
            chat_history=recent_messages,
        )

        # Save the assistant's response
        ChatMessage.objects.create(
            project=project,
            role=ChatMessage.Role.ASSISTANT,
            content=result["answer"],
        )

        return Response(
            {
                "question": question,
                "answer": result["answer"],
                "sources": result["sources"],
            },
            status=status.HTTP_200_OK,
        )

    except Exception:
        return Response(
            {"error": "Something went wrong while generating the answer."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_chat_history(request, pk):
    project = get_object_or_404(
        Project,
        id=pk,
        user=request.user,
    )

    messages = ChatMessage.objects.filter(project=project).values(
        "id",
        "role",
        "content",
        "created_at",
    )

    return Response(
        list(messages),
        status=status.HTTP_200_OK,
    )
