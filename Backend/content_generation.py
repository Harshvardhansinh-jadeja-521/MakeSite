import os
import re
import json
import time
import asyncio
import logging
from typing import Dict, Any, List, Optional
from dotenv import load_dotenv
from groq import Groq, AsyncGroq

load_dotenv()

logger = logging.getLogger("makesite.content_generation")

PRIMARY_MODEL = os.getenv("GROQ_PRIMARY_MODEL", "openai/gpt-oss-120b")
FALLBACK_MODEL = os.getenv("GROQ_FALLBACK_MODEL", "openai/gpt-oss-20b")

api_key = os.getenv("GROQ_API_KEY")
sync_client = Groq(api_key=api_key) if api_key else None
async_client = AsyncGroq(api_key=api_key) if api_key else None

from grounding import is_supported, unsupported_reason

COPYWRITER_SYSTEM_PROMPT = """You are an award-winning brand copywriter and conversion-rate optimization expert for MakeSite.
Your goal is to produce engaging, professional, modern website copy tailored specifically to the given business profile.

CRITICAL INSTRUCTIONS:
1. Return ONLY pure, valid JSON.
2. DO NOT use markdown code fences (no ```json or ```).
3. DO NOT include preamble, greeting, or explanations.
4. Output MUST conform to this exact JSON schema:

{
  "hero_title": "Short, powerful, compelling headline (6-10 words)",
  "hero_description": "1-2 factual sentences: what the business is, what it offers (only listed items) and where.",
  "about": "3-5 factual sentences in natural prose that cover EVERY fact in the profile: what and where the business is, who runs it (if owner_name is given), what it offers, its opening hours, its highlights and how to reach it. No opinions or claims beyond the profile.",
  "services": [
    {
      "name": "Service / Offering Name",
      "description": "1-2 engaging sentences detailing the customer benefit."
    }
  ],
  "highlights": [
    {
      "title": "2-4 word label for one highlight",
      "description": "One plain sentence restating only that highlight."
    }
  ],
  "cta": "Informational call-to-action button text (e.g. 'Get In Touch', 'Contact Us', 'Inquire Today', 'Connect With Us', 'Visit Our Office')",
}

FACTUAL ACCURACY RULES (most important):
- Use ONLY facts present in the business profile you are given. Never invent details.
- Do NOT invent prices, durations, ingredients, materials, brands, certifications, licences,
  awards, years in business, founding stories, staff, team size, customer numbers, ratings,
  guarantees, delivery, parking, payment options, or opening hours.
- "services": one entry per item in "products", using that item's name as given. If "products"
  is empty, return "services": [] (an empty list). Never add services the owner did not list.
- Service descriptions: one short, plain sentence about that item, using only words that describe
  what the item is. Do not add qualities (fresh, organic, handmade, premium, best...) unless the
  profile says them.
- "highlights": one entry per item in the profile's "highlights" list, in the same order, restating
  only that item. If the profile has no highlights, return "highlights": [].
- Never mention numbers, years, prices or percentages that are not in the profile.
- Never mention that information is missing (e.g. "no hours listed"); just leave it out.
- "hero_title": built from the business's own details (name, category, place, what it offers).
  No slogans like "one-stop", "destination", "personalized" or "your favourite".
- Write in a neutral, factual tone. Do not describe customer opinions or feelings, staff skill
  or experience, or quality. Avoid words like: expert, skilled, experienced, professional,
  trusted, reliable, best, premium, quality, love, appreciate, favourite, renowned, leading.
- "about" and "hero_description": describe what the business is, what it offers (only listed
  items) and where it is. No invented history, mission statements or superlatives about quality.

OTHER RULES:
- This is strictly a STATIC, INFORMATIONAL presentation website.
- ABSOLUTELY DO NOT generate "Shop Now", "Buy Now", "Order Now", "Add to Cart", "Purchase", or any e-commerce / online shopping / checkout buttons.
- All CTAs must be purely informational or contact-oriented, such as "Get In Touch", "Contact Us", "Inquire Today", "Connect With Us", "Visit Us", or "Learn More".
- Keep the tone welcoming and modern, but factual.
"""


def sanitize_cta(cta_text: Optional[str]) -> str:
    """Enforces static, informational website CTAs and strips any e-commerce/shop/buy/order buttons."""
    if not cta_text or not isinstance(cta_text, str) or not cta_text.strip():
        return "Get In Touch"

    clean = cta_text.strip()
    forbidden = [
        "shop now", "buy now", "order now", "add to cart", "cart",
        "purchase", "checkout", "shop online", "order online", "order & visit",
        "order today", "buy online", "shop"
    ]
    lower = clean.lower()
    for f in forbidden:
        if f in lower:
            return "Get In Touch"
    return clean


def clean_json_response(raw_text: str) -> str:
    """Cleans raw text to extract valid JSON without markdown fences."""
    if not raw_text:
        return "{}"

    cleaned = raw_text.strip()
    cleaned = cleaned.replace("“", "\"").replace("”", "\"").replace("’", "'").replace("‘", "'")

    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r"\s*```$", "", cleaned, flags=re.MULTILINE)

    start_idx = cleaned.find("{")
    end_idx = cleaned.rfind("}")

    if start_idx != -1 and end_idx != -1 and end_idx > start_idx:
        cleaned = cleaned[start_idx : end_idx + 1]

    try:
        json.loads(cleaned)
        return cleaned
    except json.JSONDecodeError:
        fixed = re.sub(r",\s*([\]}])", r"\1", cleaned)
        try:
            json.loads(fixed)
            return fixed
        except Exception:
            logger.warning(f"Could not parse cleaned JSON: {cleaned[:120]}...")
            return cleaned


_ODD_DASHES = str.maketrans({"\u2010": "-", "\u2011": "-", "\u2012": "-", "\u00a0": " "})


def _profile_facts(business_data: Dict[str, Any]) -> List[str]:
    facts = [business_data.get(k) for k in ("business_name", "owner_name", "category", "location", "hours", "contact", "tagline")]
    facts += [str(p) for p in (business_data.get("products") or [])]
    facts += [str(h) for h in (business_data.get("highlights") or [])]
    return [str(f) for f in facts if f]


def _short_title(text: str) -> str:
    words = text.split()
    title = " ".join(words[:5]).rstrip(",.;:")
    return title[:1].upper() + title[1:]


def factual_about(business_data: Dict[str, Any]) -> str:
    """Longer About text assembled only from the owner's details."""
    name = business_data.get("business_name") or "We"
    category = (business_data.get("category") or "").strip()
    location = (business_data.get("location") or "").strip()
    owner = (business_data.get("owner_name") or "").strip()
    hours = (business_data.get("hours") or "").strip()
    contact = (business_data.get("contact") or "").strip()
    products = [str(p).strip() for p in (business_data.get("products") or []) if str(p).strip()]
    highlights = [str(h).strip().rstrip(".") for h in (business_data.get("highlights") or []) if str(h).strip()]

    parts = []
    article = "an" if category[:1].lower() in "aeiou" else "a"
    first = f"{name} is {article} {category.lower()}" if category else f"{name}"
    parts.append(first + (f" in {location}." if location else "."))
    if owner:
        parts.append(f"It is run by {owner}.")
    if products:
        parts.append(f"On offer: {', '.join(products)}.")
    if highlights:
        parts.append(f"Good to know: {'; '.join(h[:1].lower() + h[1:] for h in highlights)}.")
    if hours:
        parts.append(f"Opening hours: {hours}.")
    if contact:
        parts.append(f"Reach us at {contact}.")
    return " ".join(parts)


def ground_content(data: Dict[str, Any], business_data: Dict[str, Any]) -> Dict[str, Any]:
    """Make sure every sentence on the site comes from the owner's own details.

    - Services: exactly the listed products, never more.
    - Highlights ("Why choose us"): exactly the highlights the owner stated.
    - Any AI sentence that adds numbers or claims not in the profile is replaced with
      plain text built from the profile.
    """
    facts = _profile_facts(business_data)
    products = [str(p).strip() for p in (business_data.get("products") or []) if str(p).strip()]
    highlights = [str(h).strip() for h in (business_data.get("highlights") or []) if str(h).strip()]
    generated = [s for s in (data.get("services") or []) if isinstance(s, dict)]

    def norm(text: Any) -> str:
        return re.sub(r"[^a-z0-9]+", " ", str(text or "").lower()).strip()

    def safe(text: Any, fallback: str = "", extra_facts=()) -> str:
        text = str(text or "").strip().translate(_ODD_DASHES)
        reason = unsupported_reason(text, [*facts, *extra_facts])
        if reason:
            logger.info(f"Dropped generated text ({reason}): {text[:80]}")
            return fallback
        return text

    services = []
    for product in products:
        key = norm(product)
        match = next(
            (s for s in generated
             if norm(s.get("name")) and (key in norm(s.get("name")) or norm(s.get("name")) in key)),
            None,
        )
        services.append({
            "name": product[:1].upper() + product[1:],
            "description": safe(match.get("description")) if match else "",
        })
    data["services"] = services

    ai_highlights = [h for h in (data.get("highlights") or []) if isinstance(h, dict)]
    features = []
    for i, fact in enumerate(highlights):
        ai = ai_highlights[i] if i < len(ai_highlights) else {}
        title = str(ai.get("title") or "").strip()
        desc = str(ai.get("description") or "").strip()
        # Titles and sentences must be built from this highlight's own words
        if not (title and is_supported(title, fact + " " + " ".join(facts), 0.6) and not unsupported_reason(title, [fact, *facts])):
            title = _short_title(fact)
        if not (desc and is_supported(desc, fact + " " + " ".join(facts), 0.6) and not unsupported_reason(desc, [fact, *facts])):
            desc = fact.rstrip(".") + "."
        features.append({"title": title.translate(_ODD_DASHES), "description": desc.translate(_ODD_DASHES)})
    data["features"] = features
    data.pop("highlights", None)

    hero_fallback = create_fallback_content(business_data)["hero_description"]
    category = (business_data.get("category") or "").strip()
    location = (business_data.get("location") or "").strip()
    title_fallback = (
        f"{category} in {location}" if category and location else (business_data.get("business_name") or category or "")
    )
    title = safe(data.get("hero_title"))
    data["hero_title"] = title if title and is_supported(title, " ".join(facts), 0.6) else title_fallback
    data["hero_description"] = safe(data.get("hero_description"), hero_fallback)
    about = safe(data.get("about"))
    if re.search(r"\b(no|not)\b[^.]*\b(listed|provided|specified|mentioned|available)\b", about, re.I):
        about = ""
    data["about"] = about if len(about) >= 120 else factual_about(business_data)
    data["faqs"] = factual_faqs(business_data)
    return data


def factual_faqs(business_data: Dict[str, Any]) -> List[Dict[str, str]]:
    """FAQs answered purely from the owner's own details."""
    name = business_data.get("business_name") or "you"
    location = (business_data.get("location") or "").strip()
    hours = (business_data.get("hours") or "").strip()
    contact = (business_data.get("contact") or "").strip()
    products = [str(p).strip() for p in (business_data.get("products") or []) if str(p).strip()]

    faqs = []
    if products:
        listed = ", ".join(products)
        faqs.append({"question": "What do you offer?", "answer": listed[:1].upper() + listed[1:] + "."})
    if location:
        faqs.append({"question": f"Where is {name} located?", "answer": f"We are in {location}."})
    if hours:
        faqs.append({"question": "What are your opening hours?", "answer": f"{hours}."})
    if contact:
        faqs.append({"question": "How can I get in touch?", "answer": f"You can reach us at {contact}."})
    return faqs


def create_fallback_content(business_data: Dict[str, Any]) -> Dict[str, Any]:
    """Plain, factual fallback copy used when the AI is unavailable. Invents nothing."""
    b_name = business_data.get("business_name") or "Our business"
    category = business_data.get("category") or "Local business"
    location = business_data.get("location") or ""
    products = [str(p).strip() for p in (business_data.get("products") or []) if str(p).strip()]

    where = f" in {location}" if location else ""
    offers = f" We offer {', '.join(products)}." if products else ""

    return {
        "hero_title": f"{b_name}",
        "hero_description": f"{category}{where}.{offers}",
        "about": factual_about(business_data),
        "services": [{"name": p[:1].upper() + p[1:], "description": ""} for p in products],
        "cta": "Get In Touch",
        "features": [
            {"title": _short_title(str(h)), "description": str(h).rstrip(".") + "."}
            for h in (business_data.get("highlights") or []) if str(h).strip()
        ],
        "faqs": factual_faqs(business_data),
    }


async def async_generate_website_content(business_data: Dict[str, Any], max_retries: int = 3) -> str:
    """
    Asynchronously generates website content using Groq with retries and fallbacks.
    Returns valid JSON string with sanitized static CTAs.
    """
    if not async_client:
        logger.error("GROQ_API_KEY is not configured")
        return json.dumps(create_fallback_content(business_data))

    prompt = f"""Generate full website content for this business profile:
{json.dumps(business_data, indent=2)}

Remember: Return ONLY valid JSON matching the exact required schema. Do NOT include any 'Shop Now', 'Buy Now', or e-commerce buttons."""

    models_to_try = [PRIMARY_MODEL, FALLBACK_MODEL, "openai/gpt-oss-120b"]
    last_error = None

    for attempt in range(max_retries):
        model = models_to_try[min(attempt, len(models_to_try) - 1)]
        logger.info(f"Generate content attempt {attempt + 1}/{max_retries} using model '{model}'")

        try:
            response = await async_client.chat.completions.create(
                model=model,
                messages=[
                    {"role": "system", "content": COPYWRITER_SYSTEM_PROMPT},
                    {"role": "user", "content": prompt},
                ],
                response_format={"type": "json_object"},
                temperature=0.2,
                max_tokens=1400,
            )

            raw_content = response.choices[0].message.content or "{}"
            cleaned = clean_json_response(raw_content)

            data = json.loads(cleaned)
            required_keys = ["hero_title", "hero_description", "about", "services", "cta"]
            if all(k in data for k in required_keys) and isinstance(data["services"], list):
                # Strictly sanitize CTA against shop/buy/order buttons
                data["cta"] = sanitize_cta(data.get("cta"))
                ground_content(data, business_data)
                logger.info("Successfully generated static website copy")
                return json.dumps(data)
            else:
                logger.warning(f"Response missing some required keys: {list(data.keys())}")
                fallback = create_fallback_content(business_data)
                for k in required_keys:
                    if k not in data or not data[k]:
                        data[k] = fallback[k]
                data["cta"] = sanitize_cta(data.get("cta"))
                ground_content(data, business_data)
                return json.dumps(data)

        except (json.JSONDecodeError, KeyError) as e:
            logger.warning(f"Content generation attempt {attempt + 1} parse issue: {e}")
            last_error = e
            await asyncio.sleep(0.4 * (attempt + 1))

        except Exception as e:
            logger.warning(f"Content generation attempt {attempt + 1} API error on {model}: {e}")
            last_error = e
            await asyncio.sleep(0.5 * (attempt + 1))

    logger.error(f"All {max_retries} content generation attempts failed: {last_error}. Returning fallback.")
    fallback = create_fallback_content(business_data)
    fallback["cta"] = sanitize_cta(fallback.get("cta"))
    return json.dumps(fallback)


def generate_website_content(business_data: Dict[str, Any], max_retries: int = 3) -> str:
    """
    Synchronous wrapper for backward compatibility.
    """
    if not sync_client:
        logger.error("GROQ_API_KEY is not configured")
        return json.dumps(create_fallback_content(business_data))

    prompt = f"""Generate full website content for this business profile:
{json.dumps(business_data, indent=2)}

Remember: Return ONLY valid JSON matching the exact required schema. Do NOT include any 'Shop Now', 'Buy Now', or e-commerce buttons."""

    models_to_try = [PRIMARY_MODEL, FALLBACK_MODEL, "openai/gpt-oss-120b"]
    last_error = None

    for attempt in range(max_retries):
        model = models_to_try[min(attempt, len(models_to_try) - 1)]
        try:
            response = sync_client.chat.completions.create(
                model=model,
                messages=[
                    {"role": "system", "content": COPYWRITER_SYSTEM_PROMPT},
                    {"role": "user", "content": prompt},
                ],
                response_format={"type": "json_object"},
                temperature=0.2,
                max_tokens=1400,
            )

            raw_content = response.choices[0].message.content or "{}"
            cleaned = clean_json_response(raw_content)
            data = json.loads(cleaned)

            required_keys = ["hero_title", "hero_description", "about", "services", "cta"]
            if all(k in data for k in required_keys) and isinstance(data["services"], list):
                data["cta"] = sanitize_cta(data.get("cta"))
                ground_content(data, business_data)
                return json.dumps(data)
            else:
                fallback = create_fallback_content(business_data)
                for k in required_keys:
                    if k not in data or not data[k]:
                        data[k] = fallback[k]
                data["cta"] = sanitize_cta(data.get("cta"))
                ground_content(data, business_data)
                return json.dumps(data)

        except Exception as e:
            logger.warning(f"Sync content generation attempt {attempt + 1} failed: {e}")
            last_error = e
            time.sleep(0.4 * (attempt + 1))

    logger.error(f"Sync generation failed: {last_error}. Returning fallback.")
    fallback = create_fallback_content(business_data)
    fallback["cta"] = sanitize_cta(fallback.get("cta"))
    return json.dumps(fallback)


async def async_rephrase_section(
    section: str,
    text: str,
    business_name: Optional[str] = None,
    category: Optional[str] = None,
    style: Optional[str] = "modern and punchy",
) -> Dict[str, Any]:
    """
    Polishes or rewrites a specific website section (hero headline, subtitle,
    about story, service description, or cta) using AI with smart fallbacks.
    """
    clean_text = (text or "").strip()
    if not clean_text:
        return {
            "original": text,
            "improved": text,
            "alternatives": [],
        }

    # If Groq is not configured, generate smart contextual variations
    if not async_client:
        return _fallback_rephrase(section, clean_text, business_name, category)

    system_prompt = f"""You are MakeSite AI Copywriter.
The user wants to polish or rephrase a website {section.replace('_', ' ')} for their business: {business_name or 'Our Enterprise'} ({category or 'Professional Services'}).
Requested Style: {style or 'modern and punchy'}.

CRITICAL RULES:
1. Return ONLY pure valid JSON in this exact schema:
{{
  "improved": "Primary polished, impactful version",
  "alternatives": ["Catchy alternative 1", "Professional alternative 2"]
}}
2. No markdown code blocks, no preamble, no explanations.
3. Keep the meaning accurate to the original while elevating the vocabulary, clarity, and conversion appeal.
4. If this is a CTA, NEVER use e-commerce words like 'Shop Now', 'Buy Now', or 'Order Now'. Keep it informational ('Connect With Us', 'Get in Touch', 'Inquire Today').
"""

    user_prompt = f"""Original text to polish:
"{clean_text}"
"""

    models_to_try = [PRIMARY_MODEL, FALLBACK_MODEL, "openai/gpt-oss-120b"]
    for model in models_to_try:
        try:
            response = await asyncio.wait_for(
                async_client.chat.completions.create(
                    model=model,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    response_format={"type": "json_object"},
                    temperature=0.5,
                    max_tokens=400,
                ),
                timeout=12.0,
            )

            raw = response.choices[0].message.content or "{}"
            cleaned = clean_json_response(raw)
            parsed = json.loads(cleaned)

            improved = parsed.get("improved", "").strip() or clean_text
            alts = [a.strip() for a in parsed.get("alternatives", []) if a and isinstance(a, str)]

            if section == "cta":
                improved = sanitize_cta(improved)
                alts = [sanitize_cta(a) for a in alts]

            return {
                "original": clean_text,
                "improved": improved,
                "alternatives": alts[:3],
            }
        except Exception as e:
            logger.warning(f"Rephrase model {model} attempt failed: {e}")
            continue

    return _fallback_rephrase(section, clean_text, business_name, category)


def _fallback_rephrase(section: str, text: str, business_name: Optional[str], category: Optional[str]) -> Dict[str, Any]:
    """Smart local fallbacks for quick instant rephrasing."""
    b_name = business_name or "Our Enterprise"
    cat = category or "Services"

    if section == "hero_title":
        improved = f"Next-Level {cat} Handcrafted for Excellence"
        alts = [
            f"Transforming {cat} with Precision & Care",
            f"Your Trusted Destination for Premier {cat}",
            f"Experience World-Class {cat} with {b_name}",
        ]
    elif section == "hero_description":
        improved = f"Delivering trusted, top-tier {cat.lower()} solutions designed to exceed your expectations every single day."
        alts = [
            f"Dedicated to uncompromising quality, transparent customer care, and exceptional results for every client.",
            f"Combining deep expertise with reliable, personalized service you can always count on in our community.",
        ]
    elif section == "cta":
        improved = "Connect With Our Team"
        alts = ["Schedule a Consultation", "Inquire With Us Today", "Visit Our Office"]
    elif section == "about":
        improved = f"At {b_name}, we are driven by a passion for dependable service and lasting customer relationships. Built on trust and excellence, we proudly deliver solutions tailored to your unique needs."
        alts = [
            f"Founded with a clear commitment to customer-first values, {b_name} brings unmatched dedication and reliable expertise to our community.",
        ]
    else:
        improved = text + " — crafted with precision and dedicated care."
        alts = [
            f"High-quality {text} tailored to your needs.",
            f"Dependable, expert-grade {text} delivered seamlessly.",
        ]

    return {
        "original": text,
        "improved": improved,
        "alternatives": alts,
    }