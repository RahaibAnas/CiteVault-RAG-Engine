import uuid
from django.db import models
from django.conf import settings
from django.core.validators import MinLengthValidator


class Project(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="projects"
    )

    name = models.CharField(
        max_length=255, validators=[MinLengthValidator(3)]
    )
    description = models.TextField(blank=True)

    vector_collection = models.CharField(max_length=255, unique=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    def save(self, *args, **kwargs):
        if not self.vector_collection:
            self.vector_collection = f"project_{self.id}"

        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


import uuid
from pathlib import Path

from django.db import models


def document_upload_path(instance, filename):
    extension = Path(filename).suffix.lower()

    return (
        f"user_projects/"
        f"user_{instance.project.user_id}/"
        f"project_{instance.project_id}/"
        f"documents/"
        f"{instance.original_filename}"
    )


class Document(models.Model):

    class ProcessingStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        PROCESSING = "processing", "Processing"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    project = models.ForeignKey(
        Project, on_delete=models.CASCADE, related_name="documents"
    )

    original_filename = models.CharField(max_length=255,unique=True)

    file = models.FileField(upload_to=document_upload_path,max_length=500)

    file_size = models.PositiveBigIntegerField(editable=False)

    file_extension = models.CharField(max_length=20, editable=False)

    mime_type = models.CharField(max_length=100, blank=True)

    status = models.CharField(
        max_length=20,
        choices=ProcessingStatus.choices,
        default=ProcessingStatus.PENDING,
    )

    error_message = models.TextField(blank=True)

    total_chunks = models.PositiveIntegerField(default=0)

    uploaded_at = models.DateTimeField(auto_now_add=True)

    processed_at = models.DateTimeField(null=True, blank=True)

    def save(self, *args, **kwargs):

        if self.file:
            self.file_size = self.file.size
            self.file_extension = Path(
                self.original_filename or self.file.name
            ).suffix.lower()

        super().save(*args, **kwargs)

    def __str__(self):
        return self.original_filename


from django.db import models


class ChatMessage(models.Model):
    class Role(models.TextChoices):
        USER = "user", "User"
        ASSISTANT = "assistant", "Assistant"

    project = models.ForeignKey(
        Project,
        on_delete=models.CASCADE,
        related_name="chat_messages",
    )
    role = models.CharField(max_length=10, choices=Role.choices)
    content = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["project", "created_at"]),
        ]

    def __str__(self):
        return f"{self.project.name} - {self.role}"
