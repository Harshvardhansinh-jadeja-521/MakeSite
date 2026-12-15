import html
import re
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field, field_validator, model_validator


def sanitize_text(value: Optional[str]) -> Optional[str]:
    """Sanitize user input against XSS and control characters while preserving unicode."""
    if value is None:
        return None
    val = value.strip()
    if not val:
        return None
    # Strip script and dangerous tags
    val = re.sub(r"<\s*script[^>]*>.*?<\s*/\s*script\s*>", "", val, flags=re.IGNORECASE | re.DOTALL)
    val = re.sub(r"<\s*iframe[^>]*>.*?<\s*/\s*iframe\s*>", "", val, flags=re.IGNORECASE | re.DOTALL)
    # Strip null bytes
    val = val.replace("\x00", "")
    return val


# ----------------------------------------------------
# Request Schemas
# ----------------------------------------------------

class BusinessRequest(BaseModel):
    description: str = Field(
        ...,
        min_length=3,
        max_length=4000,
        description="Freeform description of the business in any language (English, Hindi, etc.)",
        json_schema_extra={
            "example": "Mera naam Harsh hai. Mai Harsh Cyber Cafe chalata hu Ahmedabad mai. Open 9am to 9pm. Contact 9876543210. Hum printing, scanning aur xerox karte hai."
        }
    )

    @field_validator("description")
    @classmethod
    def validate_and_sanitize_description(cls, v: str) -> str:
        clean = sanitize_text(v)
        if not clean or len(clean) < 3:
            raise ValueError("Description must contain at least 3 characters of valid text.")
        return clean


class BusinessInfo(BaseModel):
    business_name: Optional[str] = Field(None, description="Official business name")
    owner_name: Optional[str] = Field(None, description="Owner or founder name")
    category: Optional[str] = Field(None, description="Category or industry type")
    location: Optional[str] = Field(None, description="Physical location or city/state")
    hours: Optional[str] = Field(None, description="Operating hours")
    contact: Optional[str] = Field(None, description="Phone, email, or contact handle")
    products: List[str] = Field(default_factory=list, description="List of products or services offered")
    tagline: Optional[str] = Field(None, description="Catchy tagline or slogan")
    highlights: List[str] = Field(default_factory=list, description="Other facts the owner stated (amenities, years, delivery...)")

    @field_validator("highlights", mode="before")
    @classmethod
    def clean_highlights(cls, v):
        if not isinstance(v, list):
            return []
        out = []
        for item in v:
            text = sanitize_text(str(item or "")) if item is not None else ""
            if text and len(text) <= 140:
                out.append(text)
        return out[:12]

    @field_validator("business_name", "owner_name", "category", "location", "hours", "contact", "tagline", mode="before")
    @classmethod
    def clean_strings(cls, v):
        if isinstance(v, str):
            clean = sanitize_text(v)
            return clean if clean else None
        return v

    @field_validator("products", mode="before")
    @classmethod
    def clean_products(cls, v):
        if not v:
            return []
        if isinstance(v, list):
            cleaned = []
            for item in v:
                if isinstance(item, str):
                    s = sanitize_text(item)
                    if s:
                        cleaned.append(s)
            return cleaned
        return []

    model_config = {
        "json_schema_extra": {
            "example": {
                "business_name": "Harsh Cyber Cafe",
                "owner_name": "Harsh",
                "category": "Cyber Cafe & Tech Services",
                "location": "Ahmedabad, Gujarat",
                "hours": "9:00 AM - 9:00 PM",
                "contact": "+91 9876543210",
                "products": ["High Speed Internet", "Color Printing", "Document Scanning", "Online Applications"],
                "tagline": "Your one-stop digital hub"
            }
        }
    }


class BusinessUpdateRequest(BaseModel):
    business_data: BusinessInfo
    field: str = Field(..., description="Field name to update")
    value: str = Field(..., description="New value for the field")

    @field_validator("field")
    @classmethod
    def validate_field_name(cls, v: str) -> str:
        allowed = {
            "business_name",
            "owner_name",
            "category",
            "location",
            "hours",
            "contact",
            "products",
            "tagline",
        }
        clean_field = v.strip().lower()
        if clean_field not in allowed:
            raise ValueError(f"Field '{v}' is not recognized. Allowed fields: {', '.join(sorted(allowed))}")
        return clean_field

    @field_validator("value")
    @classmethod
    def sanitize_val(cls, v: str) -> str:
        clean = sanitize_text(v)
        if not clean:
            raise ValueError("Value cannot be blank")
        return clean


# ----------------------------------------------------
# Content Models
# ----------------------------------------------------

class ServiceItem(BaseModel):
    name: str = Field(..., description="Service or product name")
    description: str = Field(..., description="Detailed benefit-oriented description")


class WebsiteContent(BaseModel):
    hero_title: str
    hero_description: str
    about: str
    services: List[ServiceItem]
    cta: str
    features: Optional[List[Dict[str, str]]] = None
    faqs: Optional[List[Dict[str, str]]] = None


# ----------------------------------------------------
# Server-side HTML Generation Models
# ----------------------------------------------------

class GenerateHtmlRequest(BaseModel):
    business_data: BusinessInfo
    content: Dict[str, Any]
    template_id: str = Field(default="modern-dark", description="Template identifier: modern-dark, minimal-clean, vibrant-gradient, corporate-pro")


class GenerateHtmlResponse(BaseModel):
    html: str
    template_id: str
    size_bytes: int


# ----------------------------------------------------
# API Response Schemas
# ----------------------------------------------------

class BusinessDataResponse(BaseModel):
    data: Dict[str, Any]
    missing_fields: List[str]
    is_complete: bool = False


class ContentGenerationResponse(BaseModel):
    content: Dict[str, Any]
    generated_at: Optional[str] = None


class HealthResponse(BaseModel):
    status: str
    version: str
    uptime_seconds: float
    groq_api_status: str
    model_primary: str
    model_fallback: str


class RephraseRequest(BaseModel):
    section: str = Field(..., description="Target section to rephrase, e.g. hero_title, hero_description, about, cta, service_name, service_description")
    text: str = Field(..., min_length=1, max_length=2000, description="Current text to polish or rewrite")
    business_name: Optional[str] = None
    category: Optional[str] = None
    style: Optional[str] = Field(default="modern and punchy", description="Requested tone or style")


class RephraseResponse(BaseModel):
    original: str
    improved: str
    alternatives: List[str] = Field(default_factory=list)


class ErrorResponse(BaseModel):
    error: str
    detail: Optional[str] = None
    request_id: Optional[str] = Field(default=None, description="Unique tracing request identifier")
    status_code: Optional[int] = Field(default=None, description="HTTP status code")
    field: Optional[str] = Field(default=None, description="Target field associated with validation error")
    retry_after: Optional[int] = Field(default=None, description="Seconds to wait before retrying for rate limits")
    raw_response: Optional[str] = None


# ----------------------------------------------------
# Authentication Models
# ----------------------------------------------------

class UserRegisterRequest(BaseModel):
    email: str = Field(..., description="User email address")
    name: str = Field(..., min_length=2, max_length=100, description="Full display name")
    password: str = Field(..., min_length=6, max_length=128, description="Account password (min 6 chars)")

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        clean = v.strip().lower()
        if not clean or "@" not in clean or "." not in clean:
            raise ValueError("Please provide a valid email address.")
        return clean

    @field_validator("name")
    @classmethod
    def sanitize_user_name(cls, v: str) -> str:
        clean = sanitize_text(v)
        if not clean or len(clean) < 2:
            raise ValueError("Name must be at least 2 characters long.")
        return clean


class UserLoginRequest(BaseModel):
    email: str = Field(..., description="User email address")
    password: str = Field(..., description="Account password")

    @field_validator("email")
    @classmethod
    def clean_login_email(cls, v: str) -> str:
        return v.strip().lower()


class UserResponse(BaseModel):
    id: int
    email: str
    name: str
    created_at: str


class AuthResponse(BaseModel):
    user: UserResponse
    token: str


# ----------------------------------------------------
# Saved Projects & History Models
# ----------------------------------------------------

class SaveProjectRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200, description="Project title or business name")
    category: Optional[str] = None
    location: Optional[str] = None
    template_id: str = Field(default="modern-dark", description="Website template identifier")
    business_data: Dict[str, Any] = Field(..., description="Business profile dictionary")
    website_content: Dict[str, Any] = Field(..., description="Generated/edited website copy dictionary")

    @field_validator("title")
    @classmethod
    def clean_title(cls, v: str) -> str:
        clean = sanitize_text(v)
        if not clean:
            raise ValueError("Project title cannot be blank.")
        return clean


class ProjectResponse(BaseModel):
    id: int
    user_id: int
    title: str
    category: Optional[str] = None
    location: Optional[str] = None
    template_id: str
    business_data: Dict[str, Any]
    website_content: Dict[str, Any]
    created_at: str
    updated_at: str


class ProjectsListResponse(BaseModel):
    projects: List[ProjectResponse]


# ----------------------------------------------------
# Training Prompts & Stats Models
# ----------------------------------------------------

class TrainingStatsResponse(BaseModel):
    total_prompts: int
    successful_prompts: int
    breakdown_by_type: Dict[str, int]
