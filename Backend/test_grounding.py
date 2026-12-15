"""Grounding: highlights must come from the description; generated copy must not add claims.

Unit checks run offline. With GROQ_API_KEY set, also runs real extraction + generation
on several descriptions and checks every sentence against the owner's words.
"""
import asyncio
import json
import os
import re

from grounding import clean_highlights, is_supported, unsupported_reason


def unit():
    desc = "Sharma Hardware, MG Road Pune. Paints and tools. Free home delivery within 5 km. Running since 1998. We accept UPI."
    hl = clean_highlights(["Free home delivery within 5 km", "Running since 1998", "Accepts UPI", "Award-winning service", "24/7 support"], desc)
    assert "Free home delivery within 5 km" in hl and "Running since 1998" in hl, hl
    assert not any("Award" in h or "24/7" in h for h in hl), hl
    assert unsupported_reason("Serving Pune since 1998.", [desc]) is None
    assert unsupported_reason("Serving Pune for over 25 years.", [desc])
    assert unsupported_reason("The best hardware store in Pune.", [desc])
    assert unsupported_reason("We offer paints and tools on MG Road.", [desc]) is None
    assert is_supported("Free delivery within 5 km", desc)
    print("  [OK] unit checks")


CASES = [
    "Sharma Hardware on MG Road, Pune. Paints, tools, plumbing and electrical supplies. Open 9 to 8, closed Sundays. "
    "Free home delivery within 5 km. Family business since 1998, run by Ramesh Sharma. We accept UPI and cards. Call 98220 12345.",
    "Bean & Bloom is an artisan cafe in Bandra, Mumbai. We serve handcrafted espresso, single-origin pour-overs, organic sourdough "
    "croissants and vegan pastries. Free Wi-Fi and pet-friendly outdoor seating. Open 7:30am to 10pm every day. Email hello@beanandbloom.in",
    "Glow Studio salon in Koramangala Bangalore. Haircuts, hair colouring, facials. Women-only. Appointments on WhatsApp 90080 11223. Open 10am-8pm, Tuesday closed.",
    "Raj Tutorials, Andheri West. Maths and science tuition for class 8 to 12. Contact 98000 11111.",
]


async def live():
    from extraction import async_extract_business_info
    from content_generation import async_generate_website_content
    from content_generation import _profile_facts

    for desc in CASES:
        data = json.loads(await async_extract_business_info(desc))
        data.pop("is_valid_business", None); data.pop("rejection_reason", None)
        content = json.loads(await async_generate_website_content(data))
        facts = _profile_facts(data) + [desc]
        texts = [content["hero_title"], content["hero_description"], content["about"]]
        texts += [s["description"] for s in content["services"]]
        texts += [f["title"] for f in content["features"]] + [f["description"] for f in content["features"]]
        problems = [(t, unsupported_reason(t, facts)) for t in texts if t and unsupported_reason(t, facts)]
        for h in data.get("highlights", []):
            assert is_supported(h, desc, 0.8), f"highlight not in description: {h}"
        assert [s["name"].lower() for s in content["services"]] == [p.lower() for p in data["products"]]
        print(f"\n  {data['business_name']}: {len(data.get('highlights', []))} highlights, "
              f"{len(content['services'])} services, {len(content['features'])} features, about {len(content['about'])} chars")
        print("    highlights:", data.get("highlights"))
        print("    hero:", content["hero_title"], "|", content["hero_description"][:120])
        print("    about:", content["about"][:260])
        assert not problems, problems
    print("\n  [OK] live generation grounded")


if __name__ == "__main__":
    unit()
    if os.getenv("GROQ_API_KEY") or os.path.exists(".env"):
        from dotenv import load_dotenv
        load_dotenv()
        asyncio.run(live())
    print("\nGROUNDING TESTS PASSED")
