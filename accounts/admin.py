from django.contrib import admin
from .models import User


# Register your models here.
@admin.register(User)
class FlashSalesAdmin(admin.ModelAdmin):
    list_display = ["email", "id", "username","role"]

    list_per_page = 10
