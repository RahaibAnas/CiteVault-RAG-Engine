from django.contrib import admin
from .models import Project,Document,ChatMessage


# Register your models here.
@admin.register(Project)
class ProjectAdmin(admin.ModelAdmin):
    list_display = [
        "id",
        "name",
        "vector_collection",
        "user__username",
        "created_at",
    ]
    list_filter = [
        "name",
    ]
    list_per_page = 10


@admin.register(Document)
class DocumentAdmin(admin.ModelAdmin):
    list_display = [
        "id",
        "project__name",
        "original_filename",
        "file_extension",
        "status",
        "total_chunks",
        "uploaded_at",
        "processed_at"
    ]
    list_filter = [
        "project__name",
    ]
    list_per_page = 10


@admin.register(ChatMessage)
class ChatAdmin(admin.ModelAdmin):
    list_display = [
        "project__name",
        "role",
        "created_at"
    ]

    list_per_page = 10
