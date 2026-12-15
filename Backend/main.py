import os
import time
import json
import logging
from typing import List, Dict, Any, Optional
from contextlib import asynccontextmanager
from dotenv import load_dotenv

# Ensure .env is loaded from Backend or root directory
load_dotenv()
load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

from fastapi import Depends, FastAPI, Request, status, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError

from schemas import (
    BusinessRequest,
    BusinessInfo,
    BusinessUpdateRequest,
    BusinessDataResponse,
    ContentGenerationResponse,
    GenerateHtmlRequest,
    GenerateHtmlResponse,
    HealthResponse,
    RephraseRequest,
    RephraseResponse,
    ErrorResponse,
    UserRegisterRequest,
    UserLoginRequest,
    UserResponse,
    AuthResponse,
    SaveProjectRequest,
    ProjectResponse,
    ProjectsListResponse,
    TrainingStatsResponse,
)
from database import (
    init_db,
    create_user,
    authenticate_user,
    create_session,
    get_user_by_token,
    delete_session,
    save_project,
    get_user_projects,
    get_project_by_id,
    delete_project,
    log_training_prompt,
    get_training_prompts,
    get_training_stats,
)
from extraction import async_extract_business_info, PRIMARY_MODEL, FALLBACK_MODEL, async_client
from validation import (
    validate_clarification_field,
    validate_field_sync,
    validate_initial_description,
)
from content_generation import async_generate_website_content, async_rephrase_section
from admin import router as admin_router, require_admin
from website_generator import (
    generate_standalone_website_html,
    get_available_templates,
)
from middleware import RequestMonitoringMiddleware, RateLimitMiddleware
from errors import get_request_id, safe_error_response
from starlette.exceptions import HTTPException as StarletteHTTPException

# ----------------------------------------------------
# Logging & State
# ----------------------------------------------------
logger = logging.getLogger("makesite.api")
START_TIME = time.time()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    logger.info("⚡ MakeSite AI API Server & SQLite DB initialized successfully")
    yield
    logger.info("MakeSite API Server shutting down gracefully")


# ----------------------------------------------------
# FastAPI Application
# ----------------------------------------------------
app = FastAPI(
    title="MakeSite AI Engine",
    description="Next-generation autonomous website generator API powered by Groq and FastAPI.",
    version="2.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# ----------------------------------------------------
# Custom Middlewares
# ----------------------------------------------------
app.add_middleware(RequestMonitoringMiddleware)
app.add_middleware(RateLimitMiddleware, max_requests=100, window_seconds=60)

# ----------------------------------------------------
# CORS Middleware
# Fully covers local dev ports (5173, 5174, 3000, etc.)
# ----------------------------------------------------
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    ],
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ----------------------------------------------------
# Helper: Determine Missing Required Fields (DRY & Validated)
# ----------------------------------------------------
REQUIRED_FIELDS = ["business_name", "category", "location", "contact"]


def get_missing_fields(business_info: BusinessInfo) -> List[str]:
    """
    Finds which essential fields are still None, blank, or invalid.
    Never marks invalid answers or random gibberish as confirmed.
    """
    missing = []
    for field in REQUIRED_FIELDS:
        val = getattr(business_info, field, None)
        if val is None or (isinstance(val, str) and not val.strip()):
            missing.append(field)
            continue
        # Strict validation: verify that the value actually satisfies rules
        validation_res = validate_field_sync(field, str(val))
        if not validation_res.valid:
            missing.append(field)
    return missing


# ----------------------------------------------------
# Global Exception Handlers
# ----------------------------------------------------
@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    req_id = get_request_id(request)
    logger.warning(f"[{req_id}] Validation error on {request.url.path}: {exc.errors()}")
    # Format friendly message from first error if available
    friendly_msg = "Invalid request payload format."
    errors = exc.errors()
    if errors and len(errors) > 0:
        first_err = errors[0]
        msg = first_err.get("msg", "")
        if "Value error," in msg:
            friendly_msg = msg.split("Value error,")[-1].strip()
        elif msg:
            friendly_msg = msg

    return safe_error_response(
        request=request,
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        error="Validation Error",
        detail=friendly_msg,
        extra={"errors": exc.errors()},
    )


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    req_id = get_request_id(request)
    logger.warning(f"[{req_id}] HTTP error on {request.url.path}: {exc.status_code} - {exc.detail}")
    return safe_error_response(
        request=request,
        status_code=exc.status_code,
        error=exc.detail if isinstance(exc.detail, str) else "HTTP Error",
        detail=exc.detail if isinstance(exc.detail, str) else str(exc.detail),
        headers=exc.headers,
    )


@app.exception_handler(Exception)
async def general_exception_handler(request: Request, exc: Exception):
    req_id = get_request_id(request)
    logger.error(f"[{req_id}] Uncaught server exception on {request.url.path}: {exc}", exc_info=True)
    return safe_error_response(
        request=request,
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        error="Internal Server Error",
        detail=None,  # Automatically replaced with safe message containing req_id
    )


# ----------------------------------------------------
# Auth Helpers
# ----------------------------------------------------
def get_current_user(request: Request) -> Optional[dict]:
    """Extracts authenticated user from Authorization header if present."""
    auth_header = request.headers.get("Authorization") or request.headers.get("authorization")
    if not auth_header:
        return None
    parts = auth_header.split()
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return get_user_by_token(parts[1])
    return None


def require_current_user(request: Request) -> dict:
    """Ensures request is authenticated or raises HTTP 401."""
    user = get_current_user(request)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please log in or create an account.",
        )
    return user


# ----------------------------------------------------
# Home & Info
# ----------------------------------------------------
@app.get("/", tags=["General"])
async def home():
    return {
        "message": "MakeSite AI API is running",
        "version": "2.0.0",
        "status": "operational",
        "docs": "/docs",
        "endpoints": [
            "POST /extract",
            "POST /update-business",
            "POST /generate-content",
            "POST /generate-html",
            "POST /rephrase-section",
            "GET /templates",
            "GET /health",
            "POST /auth/register",
            "POST /auth/login",
            "GET /auth/me",
            "POST /auth/logout",
            "POST /projects/save",
            "GET /projects",
            "GET /projects/{project_id}",
            "DELETE /projects/{project_id}",
            "GET /training-prompts/stats",
            "GET /training-prompts/export",
        ],
    }


# ----------------------------------------------------
# Health Check Endpoint
# ----------------------------------------------------
@app.get("/health", response_model=HealthResponse, tags=["General"])
async def health():
    uptime = time.time() - START_TIME
    groq_key_set = bool(os.getenv("GROQ_API_KEY"))
    return {
        "status": "healthy" if groq_key_set else "degraded",
        "version": "2.0.0",
        "uptime_seconds": round(uptime, 2),
        "groq_api_status": "configured" if groq_key_set else "missing_api_key",
        "model_primary": PRIMARY_MODEL,
        "model_fallback": FALLBACK_MODEL,
    }


# ----------------------------------------------------
# Extract Business Information
# ----------------------------------------------------
@app.post(
    "/extract",
    response_model=BusinessDataResponse,
    responses={400: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
    tags=["Core AI"],
)
async def extract(business_req: BusinessRequest, request: Request):
    """
    Extracts structured business metadata from freeform descriptions
    in English, Hindi, Hinglish, or any regional language.
    Validates against gibberish, random numbers, and off-topic prompts.
    """
    req_id = get_request_id(request)
    user = get_current_user(request)
    user_id = user["id"] if user else None

    # 1. Fast pre-validation
    is_valid, err_msg = validate_initial_description(business_req.description)
    if not is_valid:
        logger.warning(f"Rejected invalid description: {err_msg}")
        try:
            log_training_prompt(
                prompt_type="initial_description",
                prompt_text=business_req.description,
                user_id=user_id,
                request_id=req_id,
                meta_data={"error": err_msg},
                is_successful=False,
            )
        except Exception as e:
            logger.warning(f"Prompt log warning: {e}")

        return safe_error_response(
            request=request,
            status_code=status.HTTP_400_BAD_REQUEST,
            error="Invalid business description",
            detail=err_msg,
            extra={"field": "description"},
        )

    result_raw = await async_extract_business_info(business_req.description)

    try:
        data = json.loads(result_raw)

        # 2. Check if AI validation rejected the input
        if not data.get("is_valid_business", True):
            rejection_reason = data.get("rejection_reason") or (
                "Your input does not appear to describe a business or commercial service. "
                "Please describe what your business does, what services/products you offer, and where you are located."
            )
            try:
                log_training_prompt(
                    prompt_type="initial_description",
                    prompt_text=business_req.description,
                    user_id=user_id,
                    request_id=req_id,
                    meta_data={"rejection_reason": rejection_reason},
                    output_data=data,
                    is_successful=False,
                )
            except Exception as e:
                logger.warning(f"Prompt log warning: {e}")

            return safe_error_response(
                request=request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error="Invalid business description",
                detail=rejection_reason,
                extra={"field": "description"},
            )

        business_info = BusinessInfo(**data)
        missing_fields = get_missing_fields(business_info)

        # Save prompt and extracted information for training dataset
        try:
            log_training_prompt(
                prompt_type="initial_description",
                prompt_text=business_req.description,
                user_id=user_id,
                request_id=req_id,
                meta_data={"category": business_info.category, "missing_fields": missing_fields},
                output_data=business_info.model_dump(),
                is_successful=True,
            )
        except Exception as e:
            logger.warning(f"Prompt log warning: {e}")

        return {
            "data": business_info.model_dump(),
            "missing_fields": missing_fields,
            "is_complete": len(missing_fields) == 0,
        }

    except json.JSONDecodeError as e:
        logger.error(f"Failed to decode AI extraction output: {e}")
        return safe_error_response(
            request=request,
            status_code=status.HTTP_502_BAD_GATEWAY,
            error="AI Parsing Error",
            detail="Failed to parse structured response from AI model. Please try again.",
        )


# ----------------------------------------------------
# Update Business Information (Clarification flow)
# ----------------------------------------------------
@app.post(
    "/update-business",
    response_model=BusinessDataResponse,
    responses={400: {"model": ErrorResponse}},
    tags=["Core AI"],
)
async def update_business(update_req: BusinessUpdateRequest, request: Request):
    """
    Validates and applies user answers for missing fields during clarification flow.
    Rejects invalid answers with friendly error messages without altering previously accepted information.
    """
    target_field = update_req.field
    raw_value = update_req.value

    # Validate input against specific field rules and AI semantic check
    val_result = await validate_clarification_field(
        field=target_field,
        value=raw_value,
        async_client=async_client
    )

    if not val_result.valid:
        logger.info(f"Rejected invalid clarification value for '{target_field}': {val_result.error}")
        return safe_error_response(
            request=request,
            status_code=status.HTTP_400_BAD_REQUEST,
            error=f"Invalid {target_field.replace('_', ' ').title()}",
            detail=val_result.error or f"Please provide a valid {target_field.replace('_', ' ')}.",
            extra={"field": target_field, "value": raw_value},
        )

    # Use the cleaned/normalized value
    business_dict = update_req.business_data.model_dump()
    business_dict[target_field] = val_result.cleaned_value

    # Re-validate model
    updated_business = BusinessInfo(**business_dict)
    missing_fields = get_missing_fields(updated_business)

    # Save clarification prompt for model training
    try:
        req_id = get_request_id(request)
        user = get_current_user(request)
        log_training_prompt(
            prompt_type="clarification",
            prompt_text=f"{target_field}: {raw_value}",
            user_id=user["id"] if user else None,
            request_id=req_id,
            meta_data={"field": target_field, "raw_value": raw_value, "cleaned_value": val_result.cleaned_value},
            output_data=updated_business.model_dump(),
            is_successful=True,
        )
    except Exception as e:
        logger.warning(f"Prompt log warning: {e}")

    return {
        "data": updated_business.model_dump(),
        "missing_fields": missing_fields,
        "is_complete": len(missing_fields) == 0,
    }


# ----------------------------------------------------
# Generate Website Content
# ----------------------------------------------------
@app.post(
    "/generate-content",
    response_model=ContentGenerationResponse,
    responses={400: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
    tags=["Core AI"],
)
async def generate_content(content_req: BusinessInfo, request: Request):
    """
    Generates compelling, conversion-focused website copy (hero, about,
    services, and CTA) using the extracted business profile.
    Guarded: All required fields must be properly validated before generating.
    """
    missing = get_missing_fields(content_req)
    if missing:
        logger.warning(f"Attempted content generation with missing or invalid fields: {missing}")
        return safe_error_response(
            request=request,
            status_code=status.HTTP_400_BAD_REQUEST,
            error="Incomplete Business Profile",
            detail=f"Cannot generate website. The following required fields are missing or invalid: {', '.join(missing)}. Please provide all required details before proceeding.",
        )

    result_raw = await async_generate_website_content(content_req.model_dump())

    try:
        content = json.loads(result_raw)

        # Log content generation prompt & output for training
        try:
            req_id = get_request_id(request)
            user = get_current_user(request)
            log_training_prompt(
                prompt_type="content_generation",
                prompt_text=f"Business: {content_req.business_name} | Category: {content_req.category} | Location: {content_req.location} | Products: {', '.join(content_req.products)}",
                user_id=user["id"] if user else None,
                request_id=req_id,
                meta_data={"business_name": content_req.business_name, "category": content_req.category},
                output_data=content,
                is_successful=True,
            )
        except Exception as e:
            logger.warning(f"Prompt log warning: {e}")

        return {
            "content": content,
            "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }

    except json.JSONDecodeError as e:
        logger.error(f"Failed to parse content generation JSON: {e}")
        return safe_error_response(
            request=request,
            status_code=status.HTTP_502_BAD_GATEWAY,
            error="AI Parsing Error",
            detail="Failed to generate website copy format. Please try again.",
        )


# ----------------------------------------------------
# Server-side HTML Generator
# ----------------------------------------------------
@app.post(
    "/generate-html",
    response_model=GenerateHtmlResponse,
    responses={400: {"model": ErrorResponse}},
    tags=["Website Generator"],
)
async def generate_html(html_req: GenerateHtmlRequest, request: Request):
    """
    Renders standalone production-ready HTML with embedded CSS and modern
    typography for direct preview or download.
    Guarded: All required fields must be properly validated before generating.
    """
    missing = get_missing_fields(html_req.business_data)
    if missing:
        logger.warning(f"Attempted HTML generation with missing or invalid fields: {missing}")
        return safe_error_response(
            request=request,
            status_code=status.HTTP_400_BAD_REQUEST,
            error="Incomplete Business Profile",
            detail=f"Cannot generate website HTML. Required fields missing or invalid: {', '.join(missing)}.",
        )

    html_output = generate_standalone_website_html(
        business_data=html_req.business_data.model_dump(),
        content=html_req.content,
        template_id=html_req.template_id,
    )

    return {
        "html": html_output,
        "template_id": html_req.template_id,
        "size_bytes": len(html_output.encode("utf-8")),
    }


# ----------------------------------------------------
# AI Rephrase / Polish Section Endpoint
# ----------------------------------------------------
@app.post(
    "/rephrase-section",
    response_model=RephraseResponse,
    responses={400: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
    tags=["Core AI"],
)
async def rephrase_section(rephrase_req: RephraseRequest, request: Request):
    """
    Polishes, elevates, or rewrites a specific website section (headline,
    subtitle, about story, service, or CTA) with compelling AI suggestions.
    """
    req_id = get_request_id(request)
    try:
        result = await async_rephrase_section(
            section=rephrase_req.section,
            text=rephrase_req.text,
            business_name=rephrase_req.business_name,
            category=rephrase_req.category,
            style=rephrase_req.style,
        )

        # Log rephrase prompt & output for model training
        try:
            user = get_current_user(request)
            log_training_prompt(
                prompt_type="rephrase_section",
                prompt_text=rephrase_req.text,
                user_id=user["id"] if user else None,
                request_id=req_id,
                meta_data={
                    "section": rephrase_req.section,
                    "style": rephrase_req.style,
                    "business_name": rephrase_req.business_name,
                    "category": rephrase_req.category,
                },
                output_data=result,
                is_successful=True,
            )
        except Exception as e:
            logger.warning(f"Prompt log warning: {e}")

        return result
    except Exception as exc:
        logger.error(f"[{req_id}] Rephrase section error: {exc}", exc_info=True)
        return safe_error_response(
            request=request,
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            error="Rephrase Service Error",
            detail=None,
        )


# ----------------------------------------------------
# Available Templates
# ----------------------------------------------------
@app.get("/templates", tags=["Website Generator"])
async def templates():
    """Returns list of all available website design templates."""
    return {
        "templates": get_available_templates()
    }


# ----------------------------------------------------
# Authentication Endpoints
# ----------------------------------------------------
@app.post(
    "/auth/register",
    response_model=AuthResponse,
    responses={400: {"model": ErrorResponse}},
    tags=["Authentication"],
)
async def register(register_req: UserRegisterRequest, request: Request):
    """Creates a new user account and returns an active session token."""
    try:
        user = create_user(
            email=register_req.email,
            name=register_req.name,
            password=register_req.password,
        )
        token = create_session(user["id"])
        return {
            "user": user,
            "token": token,
        }
    except ValueError as e:
        return safe_error_response(
            request=request,
            status_code=status.HTTP_400_BAD_REQUEST,
            error="Registration Failed",
            detail=str(e),
        )


@app.post(
    "/auth/login",
    response_model=AuthResponse,
    responses={401: {"model": ErrorResponse}},
    tags=["Authentication"],
)
async def login(login_req: UserLoginRequest, request: Request):
    """Authenticates user credentials and returns session token."""
    user = authenticate_user(login_req.email, login_req.password)
    if not user:
        return safe_error_response(
            request=request,
            status_code=status.HTTP_401_UNAUTHORIZED,
            error="Authentication Failed",
            detail="Incorrect email or password. Please verify your credentials and try again.",
        )

    token = create_session(user["id"])
    return {
        "user": user,
        "token": token,
    }


@app.get("/auth/me", tags=["Authentication"])
async def me(request: Request):
    """Returns profile information for currently authenticated user."""
    user = require_current_user(request)
    return {"user": user}


@app.post("/auth/logout", tags=["Authentication"])
async def logout(request: Request):
    """Invalidates current session token."""
    auth_header = request.headers.get("Authorization") or request.headers.get("authorization")
    if auth_header:
        parts = auth_header.split()
        if len(parts) == 2 and parts[0].lower() == "bearer":
            delete_session(parts[1])
    return {"success": True, "message": "Logged out successfully"}


# ----------------------------------------------------
# Project History Endpoints
# ----------------------------------------------------
@app.post(
    "/projects/save",
    response_model=ProjectResponse,
    responses={401: {"model": ErrorResponse}, 400: {"model": ErrorResponse}},
    tags=["Projects & History"],
)
async def save_user_project(project_req: SaveProjectRequest, request: Request):
    """Saves or updates a website generation project to the authenticated user's history."""
    user = require_current_user(request)
    try:
        project = save_project(
            user_id=user["id"],
            title=project_req.title,
            category=project_req.category,
            location=project_req.location,
            template_id=project_req.template_id,
            business_data=project_req.business_data,
            website_content=project_req.website_content,
        )
        return project
    except Exception as e:
        req_id = get_request_id(request)
        logger.error(f"[{req_id}] Error saving project: {e}", exc_info=True)
        return safe_error_response(
            request=request,
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            error="Save Project Error",
            detail="Could not save project to history. Please try again.",
        )


@app.get(
    "/projects",
    response_model=ProjectsListResponse,
    responses={401: {"model": ErrorResponse}},
    tags=["Projects & History"],
)
async def list_user_projects(request: Request):
    """Returns list of all saved websites belonging to authenticated user."""
    user = require_current_user(request)
    projects = get_user_projects(user["id"])
    return {"projects": projects}


@app.get(
    "/projects/{project_id}",
    response_model=ProjectResponse,
    responses={401: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
    tags=["Projects & History"],
)
async def get_single_project(project_id: int, request: Request):
    """Fetches a specific saved website project by ID."""
    user = require_current_user(request)
    project = get_project_by_id(project_id, user["id"])
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project with ID {project_id} not found in your account.",
        )
    return project


@app.delete(
    "/projects/{project_id}",
    responses={401: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
    tags=["Projects & History"],
)
async def delete_user_project(project_id: int, request: Request):
    """Deletes a saved website project from user's history."""
    user = require_current_user(request)
    success = delete_project(project_id, user["id"])
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project with ID {project_id} not found.",
        )
    return {"success": True, "message": "Project deleted successfully"}


# ----------------------------------------------------
# Training Prompts & Dataset Endpoints
# ----------------------------------------------------
@app.get(
    "/training-prompts/stats",
    response_model=TrainingStatsResponse,
    tags=["Training Prompts"],
    dependencies=[Depends(require_admin)],
)
async def training_stats():
    """Returns dataset metrics for captured user prompts to be used in model fine-tuning."""
    return get_training_stats()


@app.get("/training-prompts/export", tags=["Training Prompts"], dependencies=[Depends(require_admin)])
async def export_training_prompts(
    limit: int = 200,
    offset: int = 0,
    prompt_type: Optional[str] = None,
):
    """Exports captured user prompts and paired outputs formatted for AI fine-tuning datasets."""
    prompts = get_training_prompts(limit=limit, offset=offset, prompt_type=prompt_type)
    return {
        "count": len(prompts),
        "prompts": prompts,
    }


# Admin API (key-protected; see admin.py)
app.include_router(admin_router)
