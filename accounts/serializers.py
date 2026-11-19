from django.contrib.auth import get_user_model
from rest_framework import serializers

User = get_user_model()


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email","username" ,"password"]
        read_only_fields = ["id"]
        extra_kwargs = {
            "email": {"required": True},
            "password": {"required": True, "write_only": True, "min_length": 3},
        }

    def create(self, validated_data):
        email = validated_data["email"]
        password = validated_data["password"]
        username = validated_data["username"]

        return User.objects.create_user(
            email=email, password=password, username=username
        )
