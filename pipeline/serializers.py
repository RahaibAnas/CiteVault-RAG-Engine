from pathlib import Path

from rest_framework import serializers

from .models import Project, Document

MAX_DOCUMENT_SIZE = 5 * 1024 * 1024  # 5 MB
ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt"}


class ProjectSerializer(serializers.ModelSerializer):
    class Meta:
        model = Project
        fields = ["id", "name", "description", "created_at"]
        read_only_fields = ["id", "created_at"]

        extra_kwargs = {
            "name": {
                "required": True,
                "min_length": 3,
            }
        }


class DocumentSerializer(serializers.ModelSerializer):

    class Meta:
        model = Document
        fields = [
            "id",
            "original_filename",
            "file",
            "file_size",
            "file_extension",
            "mime_type",
            "status",
            "uploaded_at",
        ]

        read_only_fields = [
            "id",
            "file_size",
            "file_extension",
            "status",
            "uploaded_at",
        ]

    def validate_file(self, uploaded_file):

        extension = Path(uploaded_file.name).suffix.lower()

        if extension not in ALLOWED_EXTENSIONS:
            raise serializers.ValidationError(
                "Only PDF, DOCX, and TXT files are allowed."
            )

        if uploaded_file.size > MAX_DOCUMENT_SIZE:
            raise serializers.ValidationError("File size must not exceed 5 MB.")

        if uploaded_file.size == 0:
            raise serializers.ValidationError("Empty files are not allowed.")

        return uploaded_file


class ChatRequestSerializer(serializers.Serializer):

    question = serializers.CharField(
        required=True,
        min_length=2,
        max_length=4000,
        trim_whitespace=True,
    )
