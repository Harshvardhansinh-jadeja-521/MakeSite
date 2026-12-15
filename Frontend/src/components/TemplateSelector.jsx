import { useState, useEffect } from "react";
import "./TemplateSelector.css";
import { getTemplates } from "../api";
import Icon from "./Icons";

const FALLBACK_TEMPLATES = [
  {
    id: "modern-dark",
    name: "Neon Cyber / Dark Luxe",
    category: "Technology & Modern",
    description: "Deep obsidian glassmorphism with glowing neon cyan & indigo accents, 3D cards, and high-tech elegance.",
    badge: "Popular",
    accent: "#3b82f6",
    accent_secondary: "#06b6d4",
    bg_type: "dark",
    palette: ["#090b10", "#121622", "#3b82f6", "#06b6d4", "#f0f4f8"],
  },
  {
    id: "minimal-clean",
    name: "Minimalist Studio",
    category: "Editorial & Design",
    description: "Crisp editorial layout with Swiss typography, monochrome contrast, generous whitespace, and subtle borders.",
    badge: "Clean",
    accent: "#18181b",
    accent_secondary: "#10b981",
    bg_type: "light",
    palette: ["#fcfcfd", "#f4f4f5", "#18181b", "#71717a", "#10b981"],
  },
  {
    id: "vibrant-gradient",
    name: "Aurora Vibrant",
    category: "Creative & SaaS",
    description: "Fluid modern gradients, glowing pill badges, smooth card animations, and vivid creative styling.",
    badge: "Trendy",
    accent: "#2563eb",
    accent_secondary: "#06b6d4",
    bg_type: "dark",
    palette: ["#0b0d17", "#131b2e", "#2563eb", "#06b6d4", "#f9fafb"],
  },
  {
    id: "corporate-pro",
    name: "Enterprise Executive",
    category: "Corporate & Finance",
    description: "Authoritative deep navy and warm champagne palette, structured trust badges, and boardroom-ready credibility.",
    badge: "Business",
    accent: "#0f2b48",
    accent_secondary: "#d97706",
    bg_type: "light",
    palette: ["#f8fafc", "#ffffff", "#0f2b48", "#1e3a5f", "#d97706"],
  },
  {
    id: "warm-artisan",
    name: "Sunset Bistro / Warm Artisan",
    category: "Culinary & Boutique",
    description: "Earthy terracotta, honey amber, and warm cream with elegant serif headlines, perfect for cafes, restaurants, and craft stores.",
    badge: "Artisan",
    accent: "#c2410c",
    accent_secondary: "#d97706",
    bg_type: "warm",
    palette: ["#fdfbf7", "#fef3c7", "#c2410c", "#78350f", "#292524"],
  },
  {
    id: "emerald-wellness",
    name: "Emerald Oasis / Health & Spa",
    category: "Wellness & Medical",
    description: "Soothing eucalyptus, deep emerald, and soft mint tones with zen rounded curves, ideal for clinics, yoga, therapy, and spas.",
    badge: "Wellness",
    accent: "#059669",
    accent_secondary: "#10b981",
    bg_type: "calm",
    palette: ["#f0fdf4", "#ffffff", "#065f46", "#059669", "#34d399"],
  },
  {
    id: "tech-bold",
    name: "Cyber High-Impact / Dev Hub",
    category: "Agency & Engineering",
    description: "High-contrast matrix black with acid lime & electric blue accents, terminal typography, and ultra-dynamic geometric blocks.",
    badge: "High Energy",
    accent: "#84cc16",
    accent_secondary: "#3b82f6",
    bg_type: "dark",
    palette: ["#050505", "#111111", "#84cc16", "#3b82f6", "#e5e7eb"],
  },
  {
    id: "rose-atelier",
    name: "Rose Atelier",
    category: "Beauty & Boutique",
    description: "Blush, cream and deep plum with elegant serif headlines. Made for salons, beauty studios, boutiques, florists and bridal stores.",
    badge: "Elegant",
    accent: "#9d174d",
    accent_secondary: "#f9a8d4",
    bg_type: "warm",
    palette: ["#fdf6f4", "#fbe9e7", "#9d174d", "#f9a8d4", "#3b1d2a"],
  },
  {
    id: "coastal-breeze",
    name: "Coastal Breeze",
    category: "Travel & Hospitality",
    description: "Sea teal, sand and bright white with soft rounded shapes. Ideal for hotels, homestays, travel agents, tour operators and beach cafés.",
    badge: "Fresh",
    accent: "#0e7490",
    accent_secondary: "#67e8f9",
    bg_type: "light",
    palette: ["#f4fbfc", "#e0f2f4", "#0e7490", "#67e8f9", "#0c3141"],
  },
  {
    id: "ironworks",
    name: "Ironworks",
    category: "Trades & Construction",
    description: "Charcoal and safety yellow with bold condensed headings. Built for contractors, plumbers, electricians, mechanics and repair shops.",
    badge: "Rugged",
    accent: "#facc15",
    accent_secondary: "#f97316",
    bg_type: "dark",
    palette: ["#141414", "#232323", "#facc15", "#f97316", "#f5f5f4"],
  },
  {
    id: "bright-academy",
    name: "Bright Academy",
    category: "Education & Coaching",
    description: "Sunflower, indigo and mint with friendly rounded cards. Great for tutors, coaching classes, schools, daycares and training centres.",
    badge: "Friendly",
    accent: "#4338ca",
    accent_secondary: "#facc15",
    bg_type: "light",
    palette: ["#fffdf5", "#fef3c7", "#4338ca", "#facc15", "#1e1b4b"],
  },
  {
    id: "spice-route",
    name: "Spice Route",
    category: "Restaurants & Sweets",
    description: "Saffron, turmeric and deep maroon with a rich serif. Made for restaurants, dhabas, sweet shops, caterers and cloud kitchens.",
    badge: "Hearty",
    accent: "#b4231b",
    accent_secondary: "#f59e0b",
    bg_type: "warm",
    palette: ["#fff8ef", "#fdebd3", "#b4231b", "#f59e0b", "#3a1408"],
  },
  {
    id: "fresh-market",
    name: "Fresh Market",
    category: "Grocery & Kirana",
    description: "Leafy green on clean white with friendly rounded type. Ideal for kirana stores, supermarkets, dairies, fruit and vegetable shops.",
    badge: "Everyday",
    accent: "#15803d",
    accent_secondary: "#facc15",
    bg_type: "light",
    palette: ["#f6fbf3", "#e3f4dc", "#15803d", "#facc15", "#14321b"],
  },
  {
    id: "care-clinic",
    name: "Care Clinic",
    category: "Doctors & Pharmacy",
    description: "Clinical blue and soft white with clear, readable type. For clinics, doctors, dentists, pharmacies and diagnostic labs.",
    badge: "Calm",
    accent: "#0369a1",
    accent_secondary: "#14b8a6",
    bg_type: "light",
    palette: ["#f4f8fd", "#e4eefa", "#0369a1", "#14b8a6", "#0b2540"],
  },
  {
    id: "ledger-law",
    name: "Ledger & Law",
    category: "Law & Accounting",
    description: "Navy and parchment with a classic serif. Suits law firms, chartered accountants, tax consultants and notaries.",
    badge: "Formal",
    accent: "#1e3a5f",
    accent_secondary: "#a16207",
    bg_type: "calm",
    palette: ["#f7f5ef", "#ece7da", "#1e3a5f", "#a16207", "#13233a"],
  },
  {
    id: "urban-fit",
    name: "Urban Fit",
    category: "Gyms & Fitness",
    description: "Black, steel and power red with tall condensed headlines. Built for gyms, fitness studios, dance and martial-arts classes.",
    badge: "Bold",
    accent: "#ef4444",
    accent_secondary: "#f4f4f5",
    bg_type: "dark",
    palette: ["#0c0c0d", "#1d1d20", "#ef4444", "#f4f4f5", "#f4f4f5"],
  },
  {
    id: "sugar-crumb",
    name: "Sugar & Crumb",
    category: "Bakery & Cakes",
    description: "Cream, cocoa and mint with a soft serif. Made for bakeries, cake studios, patisseries, dessert parlours and home bakers.",
    badge: "Sweet",
    accent: "#7c3f1d",
    accent_secondary: "#6ee7b7",
    bg_type: "warm",
    palette: ["#fdf8f2", "#f5e9dc", "#7c3f1d", "#6ee7b7", "#3b2418"],
  },
  {
    id: "estate-prime",
    name: "Estate Prime",
    category: "Real Estate",
    description: "Ink navy, ivory and brushed gold with refined serif headings. For real-estate agents, property dealers, builders and interior firms.",
    badge: "Premium",
    accent: "#a47b1b",
    accent_secondary: "#0f172a",
    bg_type: "light",
    palette: ["#fafaf7", "#f1efe7", "#a47b1b", "#0f172a", "#0f172a"],
  },
  {
    id: "torque-garage",
    name: "Torque Garage",
    category: "Auto Service",
    description: "Gunmetal and safety orange with heavy grotesk type. For car and bike service centres, garages, tyre shops and detailing studios.",
    badge: "Rugged",
    accent: "#f97316",
    accent_secondary: "#94a3b8",
    bg_type: "dark",
    palette: ["#101215", "#1f2329", "#f97316", "#94a3b8", "#f1f5f9"],
  },
  {
    id: "pixel-studio",
    name: "Pixel Studio",
    category: "Photo & Creative",
    description: "Gallery black with a vivid fuchsia accent and geometric type. For photographers, videographers, designers and creative studios.",
    badge: "Artistic",
    accent: "#e879f9",
    accent_secondary: "#22d3ee",
    bg_type: "dark",
    palette: ["#0a0a0b", "#1a1a1e", "#e879f9", "#22d3ee", "#fafafa"],
  },
  {
    id: "green-thumb",
    name: "Green Thumb",
    category: "Nursery & Garden",
    description: "Sage, olive and soil brown with airy type. For plant nurseries, gardeners, landscapers, organic farms and florists.",
    badge: "Natural",
    accent: "#4d7c0f",
    accent_secondary: "#92400e",
    bg_type: "calm",
    palette: ["#f3f6ee", "#e5ecda", "#4d7c0f", "#92400e", "#1f2d16"],
  },
  {
    id: "paws-care",
    name: "Paws & Care",
    category: "Pets & Vets",
    description: "Warm violet and sunny yellow with rounded type. For pet shops, vets, groomers, pet boarding and trainers.",
    badge: "Playful",
    accent: "#6d28d9",
    accent_secondary: "#facc15",
    bg_type: "light",
    palette: ["#fdfbff", "#f1ebfd", "#6d28d9", "#facc15", "#24164a"],
  },
  {
    id: "indigo-loom",
    name: "Indigo Loom",
    category: "Handloom & Crafts",
    description: "Hand-dyed indigo on raw cotton with an elegant serif. For handloom, sarees, textiles, handicrafts, pottery and artisan stores.",
    badge: "Heritage",
    accent: "#3730a3",
    accent_secondary: "#c2410c",
    bg_type: "warm",
    palette: ["#f8f4ec", "#ede6d6", "#3730a3", "#c2410c", "#1c1f3f"],
  },
  {
    id: "gala-events",
    name: "Gala Events",
    category: "Weddings & Events",
    description: "Midnight plum and champagne gold with graceful serif type. For wedding planners, decorators, banquet halls, caterers and jewellers.",
    badge: "Luxe",
    accent: "#d4af37",
    accent_secondary: "#f9a8d4",
    bg_type: "dark",
    palette: ["#140f18", "#251c2c", "#d4af37", "#f9a8d4", "#f7f1e8"],
  },
  {
    id: "fix-point",
    name: "Fix Point",
    category: "Phone & Electronics Repair",
    description: "Electric blue and cool grey with crisp type. For mobile repair, laptop and computer service, electronics and appliance repair shops.",
    badge: "Techy",
    accent: "#2563eb",
    accent_secondary: "#06b6d4",
    bg_type: "light",
    palette: ["#f5f7fb", "#e7ecf6", "#2563eb", "#06b6d4", "#0f1a33"],
  },
];

const FILTERS = [
  { id: "all", label: "All", match: () => true },
  { id: "light", label: "Light", match: (t) => t.bg_type === "light" },
  { id: "warm", label: "Warm & calm", match: (t) => t.bg_type === "warm" || t.bg_type === "calm" },
  { id: "dark", label: "Dark", match: (t) => t.bg_type === "dark" },
];

const shortName = (name = "") => name.split(" / ")[0];

function TemplateSelector({ selectedTemplate, recommendedTemplate, onSelect, onContinue, onBack }) {
  const [templates, setTemplates] = useState(FALLBACK_TEMPLATES);
  const [filter, setFilter] = useState("all");

  useEffect(() => {
    let active = true;
    getTemplates()
      .then((data) => {
        if (active && Array.isArray(data?.templates) && data.templates.length > 0) {
          setTemplates(data.templates);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const activeFilter = FILTERS.find((f) => f.id === filter) || FILTERS[0];
  const visible = templates.filter(activeFilter.match);
  const selected = templates.find((t) => t.id === selectedTemplate) || templates[0];

  return (
    <section className="design">
      <div className="design-head reveal">
        <div>
          <h1 className="page-title">Pick a design</h1>
          <p className="lede">You can switch designs any time in the editor.</p>
        </div>
        <div className="segmented" role="group" aria-label="Filter designs">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              className={filter === f.id ? "active" : ""}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="design-grid" key={filter}>
        {visible.map((t, i) => (
          <TemplateCard
            key={t.id}
            index={i}
            template={t}
            isSelected={selectedTemplate === t.id}
            isRecommended={recommendedTemplate === t.id}
            onSelect={onSelect}
          />
        ))}
      </div>

      <div className="design-bar glass">
        <button type="button" className="btn btn-ghost" onClick={onBack}>
          <Icon name="arrowLeft" /> Back
        </button>
        <span className="design-bar-choice">
          <span className="muted">Selected</span> <strong key={selected?.id} className="pop">{shortName(selected?.name)}</strong>
        </span>
        <button type="button" className="btn btn-accent btn-lg" onClick={onContinue} id="continue-to-preview-btn">
          Open in editor <Icon name="arrowRight" className="arrow" />
        </button>
      </div>
    </section>
  );
}

function TemplateCard({ template, index, isSelected, isRecommended, onSelect }) {
  const [bg, surface, accent, , text] = template.palette || [];
  const isDark = template.bg_type === "dark";
  const ink = isDark ? text || "#f5f5f5" : accent || "#222";

  return (
    <button
      type="button"
      className={`design-card pop ${isSelected ? "is-selected" : ""}`}
      style={{ "--i": index, "--tpl-accent": template.accent }}
      onClick={() => onSelect(template.id)}
      aria-pressed={isSelected}
    >
      <div className="mock" style={{ background: bg, color: ink }} aria-hidden="true">
        <div className="mock-nav">
          <span className="mock-logo" style={{ background: template.accent }} />
          <span className="mock-links">
            <i /> <i /> <i />
          </span>
        </div>
        <div className="mock-hero">
          <span className="mock-line mock-line-lg" />
          <span className="mock-line mock-line-md" />
          <span className="mock-btn" style={{ background: template.accent }} />
        </div>
        <div className="mock-cards">
          {[0, 1, 2].map((i) => (
            <span key={i} style={{ background: surface }} />
          ))}
        </div>
        {isSelected && (
          <span className="mock-check">
            <Icon name="check" size={14} />
          </span>
        )}
      </div>

      <div className="design-info">
        <div className="design-title-row">
          <h3>{shortName(template.name)}</h3>
          {isRecommended && <span className="design-tag">Recommended</span>}
        </div>
        <p className="design-cat">{template.category}</p>
        <p className="design-desc">{template.description}</p>
        <div className="swatches" aria-label="Colour palette">
          {template.palette?.map((c, i) => (
            <span key={i} style={{ background: c }} title={c} />
          ))}
        </div>
      </div>
    </button>
  );
}

export default TemplateSelector;
