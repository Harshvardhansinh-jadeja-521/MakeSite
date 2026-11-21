import { useState, useEffect, useRef, useMemo } from "react";
import "./WebsitePreview.css";
import JSZip from "jszip";
import { rephraseSection, generateWebsiteHtml } from "../api";
import Icon from "./Icons";
import logoImg from "../assets/logo-dark.png";
import "./EditorShell.css";

const TEMPLATE_OPTIONS = [
  { id: "modern-dark", name: "Neon Cyber" },
  { id: "minimal-clean", name: "Minimal Studio" },
  { id: "vibrant-gradient", name: "Aurora" },
  { id: "corporate-pro", name: "Enterprise" },
  { id: "warm-artisan", name: "Sunset Bistro" },
  { id: "emerald-wellness", name: "Emerald Oasis" },
  { id: "tech-bold", name: "Dev Hub" },
];

const DEVICE_OPTIONS = [
  ["desktop", "Desktop", "monitor"],
  ["tablet", "Tablet", "tablet"],
  ["mobile", "Mobile", "phone"],
];

const EDITOR_TABS = [
  { id: "hero", label: "Top" },
  { id: "about", label: "About" },
  { id: "services", label: "Services" },
  { id: "features", label: "Highlights" },
  { id: "contact", label: "Contact" },
];

function detectIndustry(category = "", businessName = "", products = []) {
  const text = `${category} ${businessName} ${Array.isArray(products) ? products.join(" ") : ""}`.toLowerCase();
  if (text.match(/cafe|café|coffee|bakery|bistro|restaurant|food|pastry|roaster|tea|brew|diner|kitchen|espresso/)) {
    return "cafe";
  }
  if (text.match(/salon|spa|wellness|beauty|hair|massage|nail|skincare|barber|aesthetic|yoga|therapy|clinic|physio/)) {
    return "salon";
  }
  if (text.match(/finance|financial|wealth|consult|advisor|invest|tax|accounting|fiduciary|audit|cpa|fund|asset|legal|attorney/)) {
    return "finance";
  }
  if (text.match(/shop|store|retail|boutique|hardware|market|print|mechanic|auto|electronics|studio|craft/)) {
    return "retail";
  }
  return "general";
}

function WebsitePreview({
  businessData,
  websiteContent,
  templateId = "warm-artisan",
  onUpdateBusinessData,
  onUpdateWebsiteContent,
  onTemplateChange,
  onBack,
  user,
  onOpenHistoryModal,
  onSaveCurrentProject,
  isProjectSaved = false,
}) {
  const [activeTemplate, setActiveTemplate] = useState(templateId);
  const [deviceMode, setDeviceMode] = useState("desktop"); // 'desktop' | 'tablet' | 'mobile'
  const [frameScrollMode, setFrameScrollMode] = useState("screen"); // 'screen' | 'full'
  const [viewMode, setViewMode] = useState("preview"); // 'preview' | 'code'
  const [downloading, setDownloading] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef(null);
  const [toastMessage, setToastMessage] = useState(null);
  const [serverHtml, setServerHtml] = useState("");
  const [htmlCache, setHtmlCache] = useState({});

  // Close the download menu on outside click / Escape
  useEffect(() => {
    if (!exportOpen) return undefined;
    const onDown = (e) => {
      if (exportRef.current && !exportRef.current.contains(e.target)) setExportOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setExportOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [exportOpen]);

  // ----------------------------------------------------
  // Interactive Editing State
  // ----------------------------------------------------
  const [isEditing, setIsEditing] = useState(false);
  const [activeEditorTab, setActiveEditorTab] = useState("hero"); // 'hero' | 'about' | 'services' | 'features' | 'faqs' | 'contact'
  const [polishingField, setPolishingField] = useState(null);
  const [polishResult, setPolishResult] = useState(null); // { field, improved, alternatives }

  // Initial and editable data state
  const [currentBusinessData, setCurrentBusinessData] = useState(() => ({ ...(businessData || {}) }));
  const [currentContent, setCurrentContent] = useState(() => ({ ...(websiteContent || {}) }));

  // Keep permanent backup of initial AI generated content for "Reset"
  const initialDataRef = useRef(JSON.parse(JSON.stringify(businessData || {})));
  const initialContentRef = useRef(JSON.parse(JSON.stringify(websiteContent || {})));

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2800);
  };

  // ----------------------------------------------------
  // Extract and Sanitize Fields
  // ----------------------------------------------------
  const businessName = currentBusinessData?.business_name || "Your Business";
  const category = currentBusinessData?.category || "Professional Services";
  const location = currentBusinessData?.location || "Regional City";
  const hours = currentBusinessData?.hours || "Regular Operating Hours";
  const contact = currentBusinessData?.contact || "";
  const products = currentBusinessData?.products || [];
  const industry = detectIndustry(category, businessName, products);

  // Content fallbacks
  const heroTitle = currentContent?.hero_title || `Premier ${category} in ${location}`;
  const heroDesc = currentContent?.hero_description || `Delivering trusted, top-tier ${typeof category === "string" ? category.toLowerCase() : category} solutions designed to exceed your expectations.`;
  const aboutText = currentContent?.about || `At ${businessName}, we take pride in delivering honest, reliable, and high-impact services across ${location}. Founded on trust and customer satisfaction.`;

  const sanitizeCta = (text, fallback = "Connect With Us Today") => {
    if (!text || typeof text !== "string" || !text.trim()) return fallback;
    const forbidden = [
      "shop now", "buy now", "order now", "add to cart", "cart",
      "purchase", "checkout", "shop online", "order online", "order & visit",
      "order today", "buy online", "shop"
    ];
    const lower = text.toLowerCase();
    for (const f of forbidden) {
      if (lower.includes(f)) {
        return fallback;
      }
    }
    return text.trim();
  };

  const cta = sanitizeCta(currentContent?.cta, "Connect With Us Today");

  // Memoised so the preview fetch effect below doesn't re-run on every render
  /* eslint-disable react-hooks/exhaustive-deps */
  const services = useMemo(() => (currentContent?.services && currentContent.services.length > 0)
    ? currentContent.services
    : products.length > 0
    ? products.map((p) => ({
        name: typeof p === "string" ? p : "Service",
        description: `High-quality ${p} tailored with precision and exceptional care.`,
      }))
    : [
        { name: "Core Services", description: `Specialized and dependable ${category} solutions.` },
        { name: "Expert Consultation", description: "Informed guidance to help you make confident decisions." },
        { name: "Dedicated Support", description: "Customer-first assistance whenever you need it." },
      ], [currentContent, currentBusinessData]);

  const features = useMemo(() => (currentContent?.features && currentContent.features.length > 0)
    ? currentContent.features
    : [
        { title: "Trusted Reliability", description: "Consistent, dependable service you can always rely on." },
        { title: "Community Focused", description: `Proudly serving customers across ${location}.` },
        { title: "Direct Communication", description: "Transparent, honest, and responsive client care." },
      ], [currentContent, currentBusinessData]);

  const faqs = useMemo(() => (currentContent?.faqs && currentContent.faqs.length > 0)
    ? currentContent.faqs
    : [
        { question: `Where is ${businessName} located?`, answer: `We are located in ${location}. Contact us anytime during: ${hours}.` },
        { question: "How do I get in touch?", answer: `You can reach out directly via ${contact || "our contact options"} or visit us during operating hours.` },
      ], [currentContent, currentBusinessData]);
  /* eslint-enable react-hooks/exhaustive-deps */

  // ----------------------------------------------------
  // Update State Handlers
  // ----------------------------------------------------
  const handleUpdateDataField = (field, value) => {
    setCurrentBusinessData((prev) => {
      const next = { ...prev, [field]: value };
      if (onUpdateBusinessData) onUpdateBusinessData(next);
      return next;
    });
    setHtmlCache({});
  };

  const handleUpdateContentField = (field, value) => {
    setCurrentContent((prev) => {
      const next = { ...prev, [field]: value };
      if (onUpdateWebsiteContent) onUpdateWebsiteContent(next);
      return next;
    });
    setHtmlCache({});
  };

  // Services
  const handleUpdateService = (idx, key, value) => {
    const list = [...services];
    list[idx] = { ...list[idx], [key]: value };
    handleUpdateContentField("services", list);
  };

  const handleAddService = () => {
    const list = [...services];
    list.push({
      name: `Specialized ${category} Service`,
      description: "Dedicated, premium quality solutions delivered by experienced professionals.",
    });
    handleUpdateContentField("services", list);
  };

  const handleDeleteService = (idx) => {
    if (services.length <= 1) {
      showToast("Keep at least one service.");
      return;
    }
    const list = services.filter((_, i) => i !== idx);
    handleUpdateContentField("services", list);
  };

  // Features
  const handleUpdateFeature = (idx, key, value) => {
    const list = [...features];
    list[idx] = { ...list[idx], [key]: value };
    handleUpdateContentField("features", list);
  };

  const handleAddFeature = () => {
    const list = [...features];
    list.push({
      title: "Guaranteed Satisfaction",
      description: "Unwavering commitment to client success and transparent communication.",
    });
    handleUpdateContentField("features", list);
  };

  const handleDeleteFeature = (idx) => {
    const list = features.filter((_, i) => i !== idx);
    handleUpdateContentField("features", list);
  };

  // FAQs
  const handleUpdateFaq = (idx, key, value) => {
    const list = [...faqs];
    list[idx] = { ...list[idx], [key]: value };
    handleUpdateContentField("faqs", list);
  };

  const handleAddFaq = () => {
    const list = [...faqs];
    list.push({
      question: "How do I book an appointment or consultation?",
      answer: `Reach out to our team at ${contact || "our office"} or visit us during open hours.`,
    });
    handleUpdateContentField("faqs", list);
  };

  const handleDeleteFaq = (idx) => {
    const list = faqs.filter((_, i) => i !== idx);
    handleUpdateContentField("faqs", list);
  };

  // Reset to AI original
  const handleResetToOriginal = () => {
    if (window.confirm("Undo all your edits and go back to the generated text?")) {
      const origData = JSON.parse(JSON.stringify(initialDataRef.current));
      const origContent = JSON.parse(JSON.stringify(initialContentRef.current));
      setCurrentBusinessData(origData);
      setCurrentContent(origContent);
      if (onUpdateBusinessData) onUpdateBusinessData(origData);
      if (onUpdateWebsiteContent) onUpdateWebsiteContent(origContent);
      setHtmlCache({});
      setPolishResult(null);
      showToast("All edits undone.");
    }
  };

  // ----------------------------------------------------
  // AI Polish Assist
  // ----------------------------------------------------
  const handleAiPolish = async (sectionKey, currentVal, tone = "modern and punchy") => {
    if (!currentVal || !String(currentVal).trim()) {
      showToast("Write something first, then ask for a rewrite.");
      return;
    }
    setPolishingField(sectionKey);
    setPolishResult(null);
    try {
      const data = await rephraseSection({
        section: sectionKey,
        text: currentVal,
        businessName: businessName,
        category: category,
        style: tone,
      });

      const allSuggestions = [data.improved, ...(data.alternatives || [])].filter(
        (item, idx, self) => item && typeof item === "string" && self.indexOf(item) === idx
      );

      setPolishResult({
        field: sectionKey,
        suggestions: allSuggestions,
      });
    } catch (err) {
      console.warn("AI Polish error:", err);
      const reqInfo = err?.requestId ? ` (Ref: ${err.requestId})` : "";
      showToast(`${err?.detail || "Couldn't get suggestions right now"}${reqInfo}`);
    } finally {
      setPolishingField(null);
    }
  };

  const applyPolishSuggestion = (fieldKey, suggestedText) => {
    if (fieldKey === "business_name" || fieldKey === "category" || fieldKey === "location" || fieldKey === "hours" || fieldKey === "contact") {
      handleUpdateDataField(fieldKey, suggestedText);
    } else {
      handleUpdateContentField(fieldKey, suggestedText);
    }
    setPolishResult(null);
    showToast("Suggestion applied.");
  };

  // ----------------------------------------------------
  // Fetch Server-Rendered HTML (Debounced & Cached)
  // ----------------------------------------------------
  useEffect(() => {
    let isCurrent = true;
    const timer = setTimeout(() => {
      const contentPayload = {
        ...currentContent,
        hero_title: heroTitle,
        hero_description: heroDesc,
        about: aboutText,
        cta: cta,
        services: services,
        features: features,
        faqs: faqs,
      };

      generateWebsiteHtml(currentBusinessData, contentPayload, activeTemplate)
        .then((data) => {
          if (isCurrent && data && data.html) {
            setServerHtml(data.html);
            setHtmlCache((prev) => ({ ...prev, [activeTemplate]: data.html }));
          }
        })
        .catch((err) => {
          console.warn("Could not fetch server-rendered HTML:", err);
        });
    }, 400);

    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [currentBusinessData, currentContent, activeTemplate, heroTitle, heroDesc, aboutText, cta, services, features, faqs]);

  // Clean filename generator
  const getSafeFileName = (name) => {
    return String(name || "website")
      .trim()
      .replace(/[^a-zA-Z0-9-_ ]/g, "")
      .replace(/\s+/g, "-")
      .toLowerCase();
  };

  // Fallback complete HTML if backend is offline
  const getCompleteHtml = () => {
    if (serverHtml) return serverHtml;

    let industryHtml = "";
    if (industry === "cafe") {
      industryHtml = `
      <div class="card" style="border-left: 4px solid #e05638; background: #131114;">
        <span style="font-size:0.85rem; font-weight:700; color:#e5a93b; text-transform:uppercase;">☕ Artisan Roastery & Daily Bakes</span>
        <h2 style="margin: 8px 0;">Signature Tasting Board & Fresh Roast Schedule</h2>
        <p style="color:#94a3b8;">Small-batch roasted beans with origin transparency, paired with slow-fermented viennoiserie.</p>
        <div style="background:rgba(255,255,255,0.04); padding:12px; border-radius:8px; margin: 16px 0; font-size:0.9rem;">
          🥐 <strong>07:30 AM:</strong> Fresh Viennoiserie &bull; ☕ <strong>All Day:</strong> Single Origin Roast &bull; 🥖 <strong>11:00 AM:</strong> Sourdough Hearth
        </div>
      </div>`;
    } else if (industry === "salon") {
      industryHtml = `
      <div class="card" style="border-left: 4px solid #10b981; background: #0c1514;">
        <span style="font-size:0.85rem; font-weight:700; color:#34d399; text-transform:uppercase;">🌿 Sanctuary Rituals & Aesthetic Care</span>
        <h2 style="margin: 8px 0;">Treatment Rituals & Holistic Sanctuary Menu</h2>
        <p style="color:#94a3b8;">Unhurried botanical sessions designed to calm the nervous system, revive skin radiance, and restore natural balance.</p>
        <div style="background:rgba(255,255,255,0.04); padding:12px; border-radius:8px; margin: 16px 0; font-size:0.9rem;">
          ✨ Private Quiet Suites &bull; 🌿 100% Non-Toxic Formulations &bull; ⏱️ Dedicated 1-on-1 Specialist Care
        </div>
      </div>`;
    } else if (industry === "finance") {
      industryHtml = `
      <div class="card" style="border-left: 4px solid #d97706; background: #0e141e;">
        <span style="font-size:0.85rem; font-weight:700; color:#fbbf24; text-transform:uppercase;">⚖️ Fiduciary Standards & Capital Governance</span>
        <h2 style="margin: 8px 0;">Fiduciary Oath & Strategic Wealth Mandates</h2>
        <p style="color:#94a3b8;">Independent advisory unburdened by institutional conflicts of interest. Strict legal duty of care dedicated exclusively to your financial wellbeing.</p>
        <div style="background:rgba(255,255,255,0.04); padding:12px; border-radius:8px; margin: 16px 0; font-size:0.9rem;">
          🛡️ <strong>The Fiduciary Standard:</strong> Transparent fees, zero hidden commissions, and quarterly fiduciary audits.
        </div>
      </div>`;
    } else if (industry === "retail") {
      industryHtml = `
      <div class="card" style="border-left: 4px solid #818cf8; background: #111422;">
        <span style="font-size:0.85rem; font-weight:700; color:#818cf8; text-transform:uppercase;">📦 Inspected Goods & In-Store Inventory</span>
        <h2 style="margin: 8px 0;">Curated Trade Showcase & Counter</h2>
        <p style="color:#94a3b8;">Hand-selected inventory, transparent origin tracking, and dependable neighborhood service.</p>
        <div style="background:rgba(255,255,255,0.04); padding:12px; border-radius:8px; margin: 16px 0; font-size:0.9rem;">
          ● In Stock & Ready for Pickup &bull; Hand-Inspected Craft &bull; Direct Local Counter
        </div>
      </div>`;
    }

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(businessName)} | ${escapeHtml(heroTitle)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;600;700;800&display=swap" rel="stylesheet">
  <style>
    html { scroll-behavior: smooth; }
    body { font-family: 'Plus Jakarta Sans', sans-serif; margin:0; padding:40px 20px; background:#08090d; color:#f8fafc; line-height:1.6; }
    .container { max-width: 900px; margin:0 auto; }
    h1 { font-size: 2.8rem; margin: 16px 0; color: #ffffff; }
    .btn { display: inline-block; background: #e05638; color: #fff; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: 700; cursor: pointer; border: none; }
    .btn:hover { background: #c2410c; }
    .card { background: #11141d; padding: 24px; border-radius: 12px; margin: 16px 0; border: 1px solid rgba(255,255,255,0.08); }
    .highlight-pulse { animation: staticPulse 1.8s ease-in-out !important; }
    @keyframes staticPulse {
      0% { transform: scale(1); outline: 3px solid transparent; }
      25% { transform: scale(1.02); outline: 3px solid #e05638; box-shadow: 0 0 35px rgba(224, 86, 56, 0.6); }
      60% { transform: scale(1.01); outline: 2px solid #e05638; box-shadow: 0 0 20px rgba(224, 86, 56, 0.4); }
      100% { transform: scale(1); outline: 3px solid transparent; }
    }
  </style>
</head>
<body>
  <div class="container">
    <p style="text-transform:uppercase; color:#e5a93b; letter-spacing:1px; font-weight:700;">${escapeHtml(category)}</p>
    <h1>${escapeHtml(heroTitle)}</h1>
    <p style="font-size:1.2rem; color:#94a3b8;">${escapeHtml(heroDesc)}</p>
    <a href="#contact" class="btn">${escapeHtml(cta)} &rarr;</a>
    <div class="card" style="margin-top:40px;">
      <h2>About ${escapeHtml(businessName)}</h2>
      <p>${escapeHtml(aboutText)}</p>
    </div>
    ${industryHtml}
    <h2>Capabilities & Services</h2>
    ${services.map((s) => `<div class="card"><h3>${escapeHtml(s.name)}</h3><p>${escapeHtml(s.description)}</p></div>`).join("")}
    <div class="card" id="contact">
      <h2>Visit & Contact Details</h2>
      <p>📍 <strong>Location:</strong> ${escapeHtml(location)}</p>
      <p>🕒 <strong>Hours:</strong> ${escapeHtml(hours)}</p>
      <p>📞 <strong>Direct Contact:</strong> ${escapeHtml(contact || "Available upon request")}</p>
      <button type="button" class="btn btn-copy-contact" data-contact="${escapeHtml(contact || location)}" style="margin-top:14px;">📋 Copy Contact Info</button>
    </div>
  </div>
  <script>
    document.addEventListener('DOMContentLoaded', function() {
      document.querySelectorAll('a[href^="#"]').forEach(function(el) {
        el.addEventListener('click', function(e) {
          var targetId = this.getAttribute('href').substring(1);
          var targetEl = document.getElementById(targetId || 'contact');
          if (targetEl) {
            e.preventDefault();
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            targetEl.classList.remove('highlight-pulse');
            void targetEl.offsetWidth;
            targetEl.classList.add('highlight-pulse');
            setTimeout(function() { targetEl.classList.remove('highlight-pulse'); }, 2000);
          }
        });
      });
      document.querySelectorAll('.btn-copy-contact').forEach(function(btn) {
        btn.addEventListener('click', function() {
          var val = this.getAttribute('data-contact') || '';
          if (val && navigator.clipboard) {
            navigator.clipboard.writeText(val).then(function() {
              alert('✓ Copied to clipboard: ' + val);
            });
          }
        });
      });
    });
  </script>
</body>
</html>`;
  };

  // Fetch freshest server HTML or fallback
  const getOrFetchHtml = async () => {
    if (htmlCache[activeTemplate] && htmlCache[activeTemplate].trim()) {
      return htmlCache[activeTemplate];
    }

    try {
      const contentPayload = {
        ...currentContent,
        hero_title: heroTitle,
        hero_description: heroDesc,
        about: aboutText,
        cta: cta,
        services: services,
        features: features,
        faqs: faqs,
      };
      const data = await generateWebsiteHtml(currentBusinessData, contentPayload, activeTemplate);
      if (data && data.html) {
        setServerHtml(data.html);
        setHtmlCache((prev) => ({ ...prev, [activeTemplate]: data.html }));
        return data.html;
      }
    } catch (e) {
      console.warn("Could not fetch server HTML, using client generator:", e);
    }

    if (serverHtml && serverHtml.trim()) {
      return serverHtml;
    }

    return getCompleteHtml();
  };

  // Download ZIP
  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      const htmlContent = await getOrFetchHtml();
      const zip = new JSZip();

      zip.file("index.html", htmlContent);
      zip.file(
        "README.txt",
        `============================================================
${businessName.toUpperCase()} — OFFICIAL WEBSITE
============================================================
Generated autonomously by MakeSite AI.
Customized & Crafted in MakeSite Studio.
Architecture: ${activeTemplate}
Category: ${category}
Location: ${location}
Contact: ${contact || "Provided on site"}

DEPLOYMENT INSTRUCTIONS:
1. Extract all files from this ZIP.
2. Double-click "index.html" to test in any web browser.
3. Every button uses smooth in-page scrolling to #contact.
4. To host online, upload "index.html" directly to Vercel, Netlify,
   GitHub Pages, or any web hosting provider.

Built with MakeSite AI Engine.
`
      );

      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${getSafeFileName(businessName)}-website-${activeTemplate}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast("ZIP downloaded.");
    } catch (err) {
      console.error("ZIP export failed:", err);
      showToast("Download failed. Try Copy HTML instead.");
    } finally {
      setDownloading(false);
    }
  };

  // Download single HTML file
  const handleDownloadHtml = async () => {
    try {
      const htmlContent = await getOrFetchHtml();
      const blob = new Blob([htmlContent], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${getSafeFileName(businessName)}-index.html`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast("index.html downloaded.");
    } catch (err) {
      console.error("HTML download failed:", err);
    }
  };

  // Copy HTML to clipboard
  const handleCopyCode = async () => {
    try {
      const htmlContent = await getOrFetchHtml();
      await navigator.clipboard.writeText(htmlContent);
      showToast("HTML copied to clipboard.");
    } catch (err) {
      console.error("Copy failed:", err);
    }
  };

  const handleScrollToTarget = (targetId, e) => {
    if (e && e.preventDefault) e.preventDefault();
    const elem = document.getElementById(targetId || "contact");
    if (!elem) return;

    const screenScrollbox = document.getElementById("device-screen-scrollbox");
    if (screenScrollbox && deviceMode !== "desktop" && frameScrollMode === "screen") {
      const containerRect = screenScrollbox.getBoundingClientRect();
      const elemRect = elem.getBoundingClientRect();
      const offsetTop = elemRect.top - containerRect.top + screenScrollbox.scrollTop;
      screenScrollbox.scrollTo({ top: Math.max(0, offsetTop - 12), behavior: "smooth" });
    } else {
      const canvas = document.querySelector(".preview-canvas-container");
      if (canvas) {
        const canvasRect = canvas.getBoundingClientRect();
        const elemRect = elem.getBoundingClientRect();
        const offsetTop = elemRect.top - canvasRect.top + canvas.scrollTop;
        canvas.scrollTo({ top: Math.max(0, offsetTop - 20), behavior: "smooth" });
      } else {
        elem.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }

    elem.classList.remove("highlight-pulse");
    void elem.offsetWidth;
    elem.classList.add("highlight-pulse");
    setTimeout(() => {
      elem.classList.remove("highlight-pulse");
    }, 1500);
  };

  const handleContactClick = (e) => {
    handleScrollToTarget("contact", e);
  };

  // Focus a specific field in the editor panel when user clicks an inline element
  const handleFocusFieldFromCanvas = (tabName, fieldId) => {
    if (!isEditing) setIsEditing(true);
    setActiveEditorTab(tabName);
    setTimeout(() => {
      const input = document.getElementById(fieldId);
      if (input) {
        input.focus();
        input.scrollIntoView({ behavior: "smooth", block: "center" });
        input.classList.add("field-spotlight");
        setTimeout(() => input.classList.remove("field-spotlight"), 1800);
      }
    }, 150);
  };

  const handleTemplateChange = (id) => {
    setActiveTemplate(id);
    onTemplateChange?.(id);
  };

  const runExport = (fn) => {
    setExportOpen(false);
    fn();
  };

  const codePreview = viewMode === "code" ? getCompleteHtml() : "";

  const skinProps = {
    templateId: activeTemplate,
    businessName,
    category,
    location,
    hours,
    contact,
    heroTitle,
    heroDesc,
    aboutText,
    cta,
    services,
    features,
    faqs,
    industry,
    onContactClick: handleContactClick,
    onNavigateToSection: handleScrollToTarget,
    isEditing,
    onUpdateDataField: handleUpdateDataField,
    onUpdateContentField: handleUpdateContentField,
    onUpdateService: handleUpdateService,
    onUpdateFeature: handleUpdateFeature,
    onUpdateFaq: handleUpdateFaq,
    onFocusField: handleFocusFieldFromCanvas,
  };

  const renderSuggestions = (field) =>
    polishResult?.field === field && (
      <div className="suggest">
        <div className="suggest-head">
          <span>
            <Icon name="sparkles" size={13} /> Suggestions
          </span>
          <button type="button" className="link-btn" onClick={() => setPolishResult(null)}>
            Dismiss
          </button>
        </div>
        {polishResult.suggestions.map((sug, i) => (
          <button
            key={i}
            type="button"
            className="suggest-item reveal"
            style={{ "--i": i }}
            onClick={() => applyPolishSuggestion(field, sug)}
          >
            {sug}
          </button>
        ))}
      </div>
    );

  const polishButton = (field, value, tone) => (
    <button
      type="button"
      className="polish-btn"
      onClick={() => handleAiPolish(field, value, tone)}
      disabled={polishingField === field}
    >
      {polishingField === field ? <span className="spinner" /> : <Icon name="sparkles" size={13} />}
      {polishingField === field ? "Rewriting…" : "Rewrite"}
    </button>
  );

  return (
    <div className={`editor-shell ${isEditing ? "is-editing-mode" : ""}`}>
      {/* ---------------- Toolbar ---------------- */}
      <header className="editor-toolbar">
        <div className="tb-group">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBack} title="Back to designs">
            <Icon name="arrowLeft" /> <span className="tb-hide">Designs</span>
          </button>
          <img src={logoImg} alt="MakeSite" className="tb-logo" />
          <label className="tb-select">
            <span className="sr-only">Design</span>
            <select
              value={activeTemplate}
              onChange={(e) => handleTemplateChange(e.target.value)}
              id="preview-template-dropdown"
            >
              {TEMPLATE_OPTIONS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="tb-group tb-center">
          <div className="segmented" aria-label="Device size">
            {DEVICE_OPTIONS.map(([id, label, icon]) => (
              <button
                key={id}
                type="button"
                className={deviceMode === id ? "active" : ""}
                onClick={() => setDeviceMode(id)}
                aria-label={label}
                title={label}
              >
                <Icon name={icon} />
              </button>
            ))}
          </div>
          {deviceMode !== "desktop" && viewMode === "preview" && (
            <div className="segmented" aria-label="Frame">
              <button
                type="button"
                className={frameScrollMode === "screen" ? "active" : ""}
                onClick={() => setFrameScrollMode("screen")}
                title="Scroll inside the device screen"
              >
                Screen
              </button>
              <button
                type="button"
                className={frameScrollMode === "full" ? "active" : ""}
                onClick={() => setFrameScrollMode("full")}
                title="Show the whole page"
              >
                Full page
              </button>
            </div>
          )}
          <div className="segmented" aria-label="View">
            <button
              type="button"
              className={viewMode === "preview" ? "active" : ""}
              onClick={() => setViewMode("preview")}
              aria-label="Preview"
              title="Preview"
            >
              <Icon name="eye" />
            </button>
            <button
              type="button"
              className={viewMode === "code" ? "active" : ""}
              onClick={() => setViewMode("code")}
              aria-label="HTML code"
              title="HTML code"
            >
              <Icon name="code" />
            </button>
          </div>
        </div>

        <div className="tb-group tb-right">
          <button
            type="button"
            className={`btn btn-sm ${isEditing ? "btn-primary" : ""}`}
            onClick={() => setIsEditing(!isEditing)}
            id="toggle-edit-mode-btn"
          >
            <Icon name={isEditing ? "check" : "pencil"} />
            {isEditing ? "Done" : "Edit text"}
          </button>

          {user && onOpenHistoryModal && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onOpenHistoryModal}
              id="tb-history-btn"
              aria-label="Saved websites"
              title="Saved websites"
            >
              <Icon name="folder" />
            </button>
          )}

          <button
            type="button"
            className={`btn btn-sm ${user && isProjectSaved ? "is-saved" : ""}`}
            onClick={onSaveCurrentProject}
            disabled={Boolean(user) && isProjectSaved}
            id="tb-save-project-btn"
          >
            <Icon name={user && isProjectSaved ? "check" : "save"} />
            {user && isProjectSaved ? "Saved" : "Save"}
          </button>

          <div className="export" ref={exportRef}>
            <button
              type="button"
              className="btn btn-accent btn-sm"
              onClick={() => setExportOpen((v) => !v)}
              aria-expanded={exportOpen}
              aria-haspopup="menu"
              disabled={downloading}
              id="download-website-zip-btn"
            >
              {downloading ? <span className="spinner" /> : <Icon name="download" />}
              {downloading ? "Packaging…" : "Download"}
            </button>
            {exportOpen && (
              <div className="export-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => runExport(handleDownloadHtml)}>
                  <Icon name="file" size={18} />
                  <span>
                    <strong>HTML file</strong>
                    <small>One index.html, ready to upload</small>
                  </span>
                </button>
                <button type="button" role="menuitem" onClick={() => runExport(handleDownloadZip)}>
                  <Icon name="archive" size={18} />
                  <span>
                    <strong>ZIP package</strong>
                    <small>index.html plus a README</small>
                  </span>
                </button>
                <button type="button" role="menuitem" onClick={() => runExport(handleCopyCode)}>
                  <Icon name="copy" size={18} />
                  <span>
                    <strong>Copy HTML</strong>
                    <small>Paste into any host or CMS</small>
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {toastMessage && (
        <div className="toast" role="status">
          {toastMessage}
        </div>
      )}

      {/* ---------------- Workspace ---------------- */}
      <div className="editor-workspace">
        {isEditing && (
          <aside className="editor-panel" id="site-editor-sidebar">
            <div className="editor-panel-head">
              <div>
                <h2>Edit text</h2>
                <p className="editor-panel-hint">Changes appear live. You can also click text on the page.</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleResetToOriginal} title="Undo all edits">
                <Icon name="rotate" /> Reset
              </button>
            </div>

            <nav className="editor-tabs" role="tablist">
              {EDITOR_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={activeEditorTab === t.id}
                  className={activeEditorTab === t.id ? "active" : ""}
                  onClick={() => setActiveEditorTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </nav>

            <div className="editor-body" key={activeEditorTab}>
              {activeEditorTab === "hero" && (
                <>
                  <div className="field reveal">
                    <label htmlFor="edit-business-name">Business name</label>
                    <input
                      id="edit-business-name"
                      className="input"
                      type="text"
                      value={businessName}
                      onChange={(e) => handleUpdateDataField("business_name", e.target.value)}
                    />
                  </div>
                  <div className="field reveal" style={{ "--i": 1 }}>
                    <label htmlFor="edit-category">Type of business</label>
                    <input
                      id="edit-category"
                      className="input"
                      type="text"
                      value={category}
                      onChange={(e) => handleUpdateDataField("category", e.target.value)}
                    />
                  </div>
                  <div className="field reveal" style={{ "--i": 2 }}>
                    <div className="field-row">
                      <label htmlFor="edit-hero-title">Headline</label>
                      {polishButton("hero_title", heroTitle, "punchy, memorable, and modern")}
                    </div>
                    <input
                      id="edit-hero-title"
                      className="input"
                      type="text"
                      value={heroTitle}
                      onChange={(e) => handleUpdateContentField("hero_title", e.target.value)}
                    />
                    {renderSuggestions("hero_title")}
                  </div>
                  <div className="field reveal" style={{ "--i": 3 }}>
                    <div className="field-row">
                      <label htmlFor="edit-hero-desc">Intro text</label>
                      {polishButton("hero_description", heroDesc, "compelling value proposition")}
                    </div>
                    <textarea
                      id="edit-hero-desc"
                      className="textarea"
                      rows={3}
                      value={heroDesc}
                      onChange={(e) => handleUpdateContentField("hero_description", e.target.value)}
                    />
                    {renderSuggestions("hero_description")}
                  </div>
                  <div className="field reveal" style={{ "--i": 4 }}>
                    <label htmlFor="edit-hero-cta">Button text</label>
                    <input
                      id="edit-hero-cta"
                      className="input"
                      type="text"
                      value={cta}
                      onChange={(e) => handleUpdateContentField("cta", e.target.value)}
                    />
                    <small className="field-hint">The button scrolls visitors to your contact details.</small>
                  </div>
                </>
              )}

              {activeEditorTab === "about" && (
                <div className="field reveal">
                  <div className="field-row">
                    <label htmlFor="edit-about-text">About your business</label>
                    {polishButton("about", aboutText, "warm, authentic, and trust-building")}
                  </div>
                  <textarea
                    id="edit-about-text"
                    className="textarea"
                    rows={8}
                    value={aboutText}
                    onChange={(e) => handleUpdateContentField("about", e.target.value)}
                  />
                  {renderSuggestions("about")}
                </div>
              )}

              {activeEditorTab === "services" && (
                <ItemList
                  title="Services"
                  items={services}
                  primaryKey="name"
                  secondaryKey="description"
                  primaryLabel="Name"
                  secondaryLabel="Description"
                  idPrefix="edit-service-card"
                  onChange={handleUpdateService}
                  onAdd={handleAddService}
                  onDelete={handleDeleteService}
                  addLabel="Add service"
                />
              )}

              {activeEditorTab === "features" && (
                <>
                  <ItemList
                    title="Why choose us"
                    items={features}
                    primaryKey="title"
                    secondaryKey="description"
                    primaryLabel="Title"
                    secondaryLabel="Description"
                    idPrefix="edit-feature-card"
                    onChange={handleUpdateFeature}
                    onAdd={handleAddFeature}
                    onDelete={handleDeleteFeature}
                    addLabel="Add highlight"
                  />
                  <ItemList
                    title="Questions & answers"
                    items={faqs}
                    primaryKey="question"
                    secondaryKey="answer"
                    primaryLabel="Question"
                    secondaryLabel="Answer"
                    idPrefix="edit-faq-card"
                    onChange={handleUpdateFaq}
                    onAdd={handleAddFaq}
                    onDelete={handleDeleteFaq}
                    addLabel="Add question"
                  />
                </>
              )}

              {activeEditorTab === "contact" && (
                <>
                  <div className="field reveal">
                    <label htmlFor="edit-location">Address or area</label>
                    <input
                      id="edit-location"
                      className="input"
                      type="text"
                      value={location}
                      onChange={(e) => handleUpdateDataField("location", e.target.value)}
                    />
                  </div>
                  <div className="field reveal" style={{ "--i": 1 }}>
                    <label htmlFor="edit-hours">Opening hours</label>
                    <input
                      id="edit-hours"
                      className="input"
                      type="text"
                      value={hours}
                      onChange={(e) => handleUpdateDataField("hours", e.target.value)}
                      placeholder="Mon–Sat, 9 AM – 9 PM"
                    />
                  </div>
                  <div className="field reveal" style={{ "--i": 2 }}>
                    <label htmlFor="edit-contact">Phone or email</label>
                    <input
                      id="edit-contact"
                      className="input"
                      type="text"
                      value={contact}
                      onChange={(e) => handleUpdateDataField("contact", e.target.value)}
                    />
                    <small className="field-hint">Required. Visitors can copy it with one tap.</small>
                  </div>
                </>
              )}
            </div>
          </aside>
        )}

        <main className={`preview-canvas-container mode-${deviceMode}`}>
          {viewMode === "code" ? (
            <div className="code-panel reveal">
              <div className="code-panel-head">
                <span>index.html · {codePreview.length.toLocaleString()} characters</span>
                <button type="button" className="btn btn-sm" onClick={handleCopyCode}>
                  <Icon name="copy" /> Copy
                </button>
              </div>
              <pre className="code-panel-body">
                <code>{codePreview}</code>
              </pre>
            </div>
          ) : deviceMode === "desktop" ? (
            <div className="device-frame device-frame-desktop" key="desktop">
              <div className={`rendered-website template-skin-${activeTemplate} ${isEditing ? "live-editing-active" : ""}`}>
                {renderTemplateSkin(skinProps)}
              </div>
            </div>
          ) : (
            <div className={`device-frame device-frame-${deviceMode} frame-${frameScrollMode}`} key={deviceMode}>
              <div className="device-notch-bar">
                <span className="notch-speaker" />
              </div>
              <div
                className="device-screen-scrollbox"
                id="device-screen-scrollbox"
                tabIndex={0}
                role="region"
                aria-label={`${deviceMode} preview`}
              >
                <div className={`rendered-website template-skin-${activeTemplate} ${isEditing ? "live-editing-active" : ""}`}>
                  {renderTemplateSkin(skinProps)}
                </div>
              </div>
              <div className="device-bottom-bar">
                <span className="device-home-pill" />
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

// Repeating editable items (services, highlights, FAQs)
function ItemList({
  title,
  items,
  primaryKey,
  secondaryKey,
  primaryLabel,
  secondaryLabel,
  idPrefix,
  onChange,
  onAdd,
  onDelete,
  addLabel,
}) {
  return (
    <div className="item-list">
      <div className="item-list-head">
        <h3>
          {title} <span className="muted">({items.length})</span>
        </h3>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onAdd}>
          <Icon name="plus" /> {addLabel}
        </button>
      </div>
      {items.map((item, idx) => (
        <div key={idx} className="item reveal" style={{ "--i": idx }} id={`${idPrefix}-${idx}`}>
          <div className="item-head">
            <span className="item-num">{String(idx + 1).padStart(2, "0")}</span>
            <button
              type="button"
              className="item-remove"
              onClick={() => onDelete(idx)}
              aria-label={`Remove ${item[primaryKey] || "item"}`}
              title="Remove"
            >
              <Icon name="trash" size={14} />
            </button>
          </div>
          <input
            className="input"
            type="text"
            aria-label={primaryLabel}
            placeholder={primaryLabel}
            value={item[primaryKey] || ""}
            onChange={(e) => onChange(idx, primaryKey, e.target.value)}
          />
          <textarea
            className="textarea"
            rows={2}
            aria-label={secondaryLabel}
            placeholder={secondaryLabel}
            value={item[secondaryKey] || ""}
            onChange={(e) => onChange(idx, secondaryKey, e.target.value)}
          />
        </div>
      ))}
    </div>
  );
}

// --------------------------------------------------------------------
// Template Skin Dispatcher & Component Renderers
// Supports direct inline editing and instant live preview
// --------------------------------------------------------------------
function renderTemplateSkin(props) {
  const {
    templateId,
    businessName,
    category,
    location,
    hours,
    contact,
    heroTitle,
    heroDesc,
    aboutText,
    cta,
    services,
    features,
    faqs,
    industry = "general",
    onContactClick,
    onNavigateToSection,
    isEditing,
    onUpdateDataField,
    onUpdateContentField,
    onUpdateService,
    onUpdateFeature,
    onUpdateFaq,
    onFocusField,
  } = props;

  return (
    <div className={`tpl-body tpl-${templateId}`}>
      {/* Sticky Navigation */}
      <nav className="tpl-nav">
        <div className="tpl-nav-inner">
          <div
            className={`tpl-brand-cluster ${isEditing ? "editable-inline-block" : ""}`}
            onClick={isEditing ? () => onFocusField("hero", "edit-business-name") : undefined}
            title={isEditing ? "Click to edit brand details in sidebar" : ""}
          >
            <span
              className="tpl-brand-name"
              contentEditable={isEditing}
              suppressContentEditableWarning={true}
              onBlur={(e) => onUpdateDataField("business_name", e.currentTarget.innerText.trim())}
            >
              {businessName}
            </span>
            <span
              className="tpl-brand-badge"
              contentEditable={isEditing}
              suppressContentEditableWarning={true}
              onBlur={(e) => onUpdateDataField("category", e.currentTarget.innerText.trim())}
            >
              {category}
            </span>
            {isEditing && <span className="inline-pen-badge">✎</span>}
          </div>
          <div className="tpl-nav-links">
            <a href="#about" onClick={(e) => onNavigateToSection ? onNavigateToSection("about", e) : onContactClick(e)}>About</a>
            <a href="#industry-module" onClick={(e) => onNavigateToSection ? onNavigateToSection("industry-module", e) : onContactClick(e)}>
              {industry === "cafe" ? "Artisan Menu" : industry === "salon" ? "Rituals" : industry === "finance" ? "Governance" : industry === "retail" ? "Showcase" : "Specialty"}
            </a>
            <a href="#services" onClick={(e) => onNavigateToSection ? onNavigateToSection("services", e) : onContactClick(e)}>Services</a>
            {features && features.length > 0 && (
              <a href="#features" onClick={(e) => onNavigateToSection ? onNavigateToSection("features", e) : onContactClick(e)}>Features</a>
            )}
            <a href="#contact" className="tpl-nav-cta" onClick={onContactClick}>Contact &darr;</a>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <header className="tpl-hero-section">
        <div className="tpl-container">
          <div
            className={`tpl-eyebrow-pill ${isEditing ? "editable-inline-block" : ""}`}
            onClick={isEditing ? () => onFocusField("contact", "edit-location") : undefined}
          >
            <span className="eyebrow-dot"></span> Verified Profile &bull;{" "}
            <span
              contentEditable={isEditing}
              suppressContentEditableWarning={true}
              onBlur={(e) => onUpdateDataField("location", e.currentTarget.innerText.trim())}
            >
              {location}
            </span>
            {isEditing && <span className="inline-pen-badge">✎</span>}
          </div>

          <div
            className={`hero-headline-wrap ${isEditing ? "editable-inline-block" : ""}`}
            onClick={isEditing ? () => onFocusField("hero", "edit-hero-title") : undefined}
            title={isEditing ? "Click to edit hero title" : ""}
          >
            <h1
              className="tpl-hero-headline"
              contentEditable={isEditing}
              suppressContentEditableWarning={true}
              onBlur={(e) => onUpdateContentField("hero_title", e.currentTarget.innerText.trim())}
            >
              {heroTitle}
            </h1>
            {isEditing && <span className="inline-pen-badge">✎</span>}
          </div>

          <div
            className={`hero-subtext-wrap ${isEditing ? "editable-inline-block" : ""}`}
            onClick={isEditing ? () => onFocusField("hero", "edit-hero-desc") : undefined}
            title={isEditing ? "Click to edit hero description" : ""}
          >
            <p
              className="tpl-hero-subtext"
              contentEditable={isEditing}
              suppressContentEditableWarning={true}
              onBlur={(e) => onUpdateContentField("hero_description", e.currentTarget.innerText.trim())}
            >
              {heroDesc}
            </p>
            {isEditing && <span className="inline-pen-badge">✎</span>}
          </div>

          <div className="tpl-hero-actions">
            <div
              className={`hero-cta-btn-wrap ${isEditing ? "editable-inline-block" : ""}`}
              onClick={isEditing ? () => onFocusField("hero", "edit-hero-cta") : undefined}
            >
              <button
                className="tpl-btn-primary"
                onClick={!isEditing ? onContactClick : undefined}
                contentEditable={isEditing}
                suppressContentEditableWarning={true}
                onBlur={(e) => onUpdateContentField("cta", e.currentTarget.innerText.trim())}
              >
                {cta} &darr;
              </button>
              {isEditing && <span className="inline-pen-badge">✎</span>}
            </div>

            <button className="tpl-btn-secondary" onClick={onContactClick}>
              📍 View Details &bull; {location}
            </button>
          </div>

          {/* Quick Business Ribbon */}
          <div className="tpl-info-ribbon">
            <div
              className={`ribbon-card ${isEditing ? "editable-inline-block" : ""}`}
              onClick={isEditing ? () => onFocusField("contact", "edit-location") : onContactClick}
              style={{ cursor: "pointer" }}
            >
              <span className="ribbon-icon">📍</span>
              <div>
                <span className="ribbon-label">Location</span>
                <strong
                  className="ribbon-val"
                  contentEditable={isEditing}
                  suppressContentEditableWarning={true}
                  onBlur={(e) => onUpdateDataField("location", e.currentTarget.innerText.trim())}
                >
                  {location}
                </strong>
              </div>
              {isEditing && <span className="inline-pen-badge">✎</span>}
            </div>

            <div
              className={`ribbon-card ${isEditing ? "editable-inline-block" : ""}`}
              onClick={isEditing ? () => onFocusField("contact", "edit-hours") : onContactClick}
              style={{ cursor: "pointer" }}
            >
              <span className="ribbon-icon">🕒</span>
              <div>
                <span className="ribbon-label">Hours</span>
                <strong
                  className="ribbon-val"
                  contentEditable={isEditing}
                  suppressContentEditableWarning={true}
                  onBlur={(e) => onUpdateDataField("hours", e.currentTarget.innerText.trim())}
                >
                  {hours}
                </strong>
              </div>
              {isEditing && <span className="inline-pen-badge">✎</span>}
            </div>

            <div
              className={`ribbon-card ${isEditing ? "editable-inline-block" : ""}`}
              onClick={isEditing ? () => onFocusField("contact", "edit-contact") : onContactClick}
              style={{ cursor: "pointer" }}
            >
              <span className="ribbon-icon">📞</span>
              <div>
                <span className="ribbon-label">Direct Contact</span>
                <strong
                  className="ribbon-val"
                  contentEditable={isEditing}
                  suppressContentEditableWarning={true}
                  onBlur={(e) => onUpdateDataField("contact", e.currentTarget.innerText.trim())}
                >
                  {contact || "Available on request"}
                </strong>
              </div>
              {isEditing && <span className="inline-pen-badge">✎</span>}
            </div>
          </div>
        </div>
      </header>

      {/* About Section */}
      <section className="tpl-section tpl-about-section" id="about">
        <div className="tpl-container">
          <div
            className={`tpl-about-card ${isEditing ? "editable-inline-block" : ""}`}
            onClick={isEditing ? () => onFocusField("about", "edit-about-text") : undefined}
          >
            <div className="tpl-about-header">
              <span className="tpl-section-badge">Our Story</span>
              <h2>About {businessName}</h2>
            </div>
            <p
              className="tpl-about-text"
              contentEditable={isEditing}
              suppressContentEditableWarning={true}
              onBlur={(e) => onUpdateContentField("about", e.currentTarget.innerText.trim())}
            >
              {aboutText}
            </p>
            {isEditing && <span className="inline-pen-badge">✎</span>}
          </div>
        </div>
      </section>

      {/* Industry-Specific Signature Module */}
      <section className={`tpl-section tpl-industry-section tpl-industry-${industry}`} id="industry-module">
        <div className="tpl-container">
          {industry === "cafe" && (
            <div className="industry-box cafe-box">
              <div className="tpl-section-header">
                <span className="tpl-section-badge">☕ Artisan Roastery & Daily Bakes</span>
                <h2>Signature Tasting Board & Counter Roster</h2>
                <p>Small-batch roasted beans with origin transparency, paired with slow-fermented viennoiserie.</p>
              </div>

              {/* Fresh Bakes Schedule Ticker */}
              <div className="cafe-schedule-ribbon">
                <div className="cafe-ticker-item">
                  <span className="ticker-icon">🥐</span>
                  <div>
                    <strong>Morning Pull: 07:30 AM</strong>
                    <span>Warm Butter Croissants & Almond Danishes</span>
                  </div>
                </div>
                <div className="cafe-ticker-item">
                  <span className="ticker-icon">☕</span>
                  <div>
                    <strong>Single-Origin Espresso: All Day</strong>
                    <span>Washed Ethiopian Yirgacheffe & Colombian Geisha</span>
                  </div>
                </div>
                <div className="cafe-ticker-item">
                  <span className="ticker-icon">🥖</span>
                  <div>
                    <strong>Sourdough Hearth: 11:00 AM</strong>
                    <span>Fresh Country Loaves & Focaccia Rounds</span>
                  </div>
                </div>
              </div>

              {/* Menu Board Grid */}
              <div className="cafe-menu-grid">
                {services.map((item, i) => (
                  <div key={i} className="cafe-menu-card">
                    <div className="cafe-card-top">
                      <h3 className="cafe-item-name">{item.name}</h3>
                      <span className="cafe-badge">{i % 2 === 0 ? "🌱 Organic Reserve" : "☕ Barista Selected"}</span>
                    </div>
                    <p className="cafe-item-desc">{item.description}</p>
                    <div className="cafe-card-meta">
                      <span className="cafe-flavor-note">
                        {i === 0 ? "Notes: Bergamot, Wild Honey, Jasmine" : i === 1 ? "Crisp Flaky Shell • 72-Hour Lamination" : "Fresh Batch Brewed Daily"}
                      </span>
                      <span className="cafe-price-tag">Artisan Crafted</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {industry === "salon" && (
            <div className="industry-box salon-box">
              <div className="tpl-section-header">
                <span className="tpl-section-badge">🌿 Sanctuary Rituals & Aesthetic Care</span>
                <h2>Treatment Rituals & Holistic Menu</h2>
                <p>Unhurried botanical sessions designed to calm the nervous system, revive skin radiance, and nurture wellbeing.</p>
              </div>

              {/* Sanctuary Guarantee */}
              <div className="salon-sanctuary-bar">
                <div className="sanctuary-badge">
                  <span className="sanctuary-icon">✨</span>
                  <span>Private Sound-Dampened Suites</span>
                </div>
                <div className="sanctuary-badge">
                  <span className="sanctuary-icon">🌿</span>
                  <span>100% Non-Toxic & Vegan Formulations</span>
                </div>
                <div className="sanctuary-badge">
                  <span className="sanctuary-icon">⏱️</span>
                  <span>Unhurried 1-on-1 Dedicated Specialist Time</span>
                </div>
              </div>

              {/* Rituals Grid */}
              <div className="salon-rituals-grid">
                {services.map((ritual, i) => {
                  const durations = ["45 Min Express Care", "60 Min Signature Ritual", "90 Min Deep Restoration"];
                  return (
                    <div key={i} className="salon-ritual-card">
                      <div className="salon-card-badge-row">
                        <span className="duration-pill">⏱️ {durations[i % durations.length]}</span>
                        <span className="purity-pill">Botanical Reserve</span>
                      </div>
                      <h3 className="salon-ritual-title">{ritual.name}</h3>
                      <p className="salon-ritual-desc">{ritual.description}</p>
                      <div className="salon-card-footer">
                        <span className="ritual-sensory">Includes Aromatherapy Scalp & Tension Release</span>
                        <button type="button" className="salon-inquire-link" onClick={onContactClick}>Inquire Availability &rarr;</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {industry === "finance" && (
            <div className="industry-box finance-box">
              <div className="tpl-section-header">
                <span className="tpl-section-badge">⚖️ Fiduciary Oath & Strategic Governance</span>
                <h2>Fiduciary Standards & Capital Advisory</h2>
                <p>Independent capital stewardship unburdened by institutional conflicts of interest. Strict legal duty of care dedicated exclusively to your financial wellbeing.</p>
              </div>

              {/* Fiduciary Oath Banner */}
              <div className="finance-oath-card">
                <div className="oath-icon-badge">🛡️</div>
                <div className="oath-body">
                  <h4>The Fiduciary Oath of Loyalty & Care</h4>
                  <p>
                    Every advisory mandate is bound by the fiduciary standard: transparent fees, zero undisclosed kickbacks, and custom-tailored capital preservation architectures.
                  </p>
                </div>
              </div>

              {/* Strategic Pillars Grid */}
              <div className="finance-pillars-grid">
                {services.map((pillar, i) => {
                  const mandates = ["Capital Preservation & Tax Shielding", "Risk Mitigation & Liquidity Governance", "Intergenerational Succession & Trust Setup"];
                  return (
                    <div key={i} className="finance-pillar-card">
                      <span className="pillar-mandate">Pillar 0{i + 1}</span>
                      <h3 className="pillar-title">{pillar.name}</h3>
                      <p className="pillar-desc">{pillar.description}</p>
                      <div className="pillar-metrics">
                        <div className="metric-item">
                          <strong>Mandate Focus:</strong>
                          <span>{mandates[i % mandates.length]}</span>
                        </div>
                        <div className="metric-item">
                          <strong>Standard:</strong>
                          <span>Quarterly Fiduciary Review</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {industry === "retail" && (
            <div className="industry-box retail-box">
              <div className="tpl-section-header">
                <span className="tpl-section-badge">📦 Inspected Goods & In-Store Inventory</span>
                <h2>Curated Showcase & Trade Counter</h2>
                <p>Hand-selected inventory, transparent origin tracking, and dependable local service.</p>
              </div>

              <div className="retail-catalog-grid">
                {services.map((item, i) => (
                  <div key={i} className="retail-item-card">
                    <div className="retail-stock-row">
                      <span className="stock-tag in-stock">● In Stock & Ready</span>
                      <span className="origin-tag">Hand Inspected</span>
                    </div>
                    <h3 className="retail-item-name">{item.name}</h3>
                    <p className="retail-item-desc">{item.description}</p>
                    <div className="retail-card-footer">
                      <span className="pickup-time">📍 Available at {location}</span>
                      <button type="button" className="retail-inquire-btn" onClick={onContactClick}>Check Details &rarr;</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {industry === "general" && (
            <div className="industry-box general-box">
              <div className="tpl-section-header">
                <span className="tpl-section-badge">★ Professional Excellence</span>
                <h2>Specialized Trade Capabilities</h2>
                <p>Dependable, verified craft standards delivered with client-first dedication across {location}.</p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Services Section */}
      <section className="tpl-section tpl-services-section" id="services">
        <div className="tpl-container">
          <div className="tpl-section-header">
            <span className="tpl-section-badge">Capabilities & Offerings</span>
            <h2>Our Core Services</h2>
            <p>Designed with meticulous attention to detail and personalized care for every customer.</p>
          </div>

          <div className="tpl-services-grid">
            {services.map((svc, sIdx) => (
              <div
                key={sIdx}
                className={`tpl-service-card ${isEditing ? "editable-inline-block" : ""}`}
                onClick={isEditing ? () => onFocusField("services", `edit-service-card-${sIdx}`) : undefined}
              >
                <div className="service-card-header">
                  <span className="service-number">0{sIdx + 1}</span>
                  <span className="service-accent-dot"></span>
                </div>
                <h3
                  contentEditable={isEditing}
                  suppressContentEditableWarning={true}
                  onBlur={(e) => onUpdateService(sIdx, "name", e.currentTarget.innerText.trim())}
                >
                  {svc.name}
                </h3>
                <p
                  contentEditable={isEditing}
                  suppressContentEditableWarning={true}
                  onBlur={(e) => onUpdateService(sIdx, "description", e.currentTarget.innerText.trim())}
                >
                  {svc.description}
                </p>
                {isEditing && <span className="inline-pen-badge">✎</span>}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features / Why Choose Us */}
      {features && features.length > 0 && (
        <section className="tpl-section tpl-features-section" id="features">
          <div className="tpl-container">
            <div className="tpl-section-header">
              <span className="tpl-section-badge">Why Choose Us</span>
              <h2>Built for Excellence</h2>
            </div>

            <div className="tpl-features-grid">
              {features.map((feat, fIdx) => (
                <div
                  key={fIdx}
                  className={`tpl-feature-card ${isEditing ? "editable-inline-block" : ""}`}
                  onClick={isEditing ? () => onFocusField("features", `edit-feature-card-${fIdx}`) : undefined}
                >
                  <div className="feature-check-icon">✓</div>
                  <div>
                    <h4
                      contentEditable={isEditing}
                      suppressContentEditableWarning={true}
                      onBlur={(e) => onUpdateFeature(fIdx, "title", e.currentTarget.innerText.trim())}
                    >
                      {feat.title}
                    </h4>
                    <p
                      contentEditable={isEditing}
                      suppressContentEditableWarning={true}
                      onBlur={(e) => onUpdateFeature(fIdx, "description", e.currentTarget.innerText.trim())}
                    >
                      {feat.description}
                    </p>
                  </div>
                  {isEditing && <span className="inline-pen-badge">✎</span>}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* FAQs Section */}
      {faqs && faqs.length > 0 && (
        <section className="tpl-section tpl-faqs-section">
          <div className="tpl-container">
            <div className="tpl-section-header">
              <span className="tpl-section-badge">Common Inquiries</span>
              <h2>Frequently Asked Questions</h2>
            </div>

            <div className="tpl-faqs-list">
              {faqs.map((faq, qIdx) => (
                <div
                  key={qIdx}
                  className={`tpl-faq-card ${isEditing ? "editable-inline-block" : ""}`}
                  onClick={isEditing ? () => onFocusField("features", `edit-faq-card-${qIdx}`) : undefined}
                >
                  <h4
                    contentEditable={isEditing}
                    suppressContentEditableWarning={true}
                    onBlur={(e) => onUpdateFaq(qIdx, "question", e.currentTarget.innerText.trim())}
                  >
                    {faq.question}
                  </h4>
                  <p
                    contentEditable={isEditing}
                    suppressContentEditableWarning={true}
                    onBlur={(e) => onUpdateFaq(qIdx, "answer", e.currentTarget.innerText.trim())}
                  >
                    {faq.answer}
                  </p>
                  {isEditing && <span className="inline-pen-badge">✎</span>}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Contact Details Card */}
      <section className="tpl-section tpl-cta-section" id="contact">
        <div className="tpl-container">
          <div className="tpl-cta-box">
            <h2>Visit & Connect with {businessName}</h2>
            <p>We are happily serving customers across {location}. Check our full schedule and details below:</p>

            <div className="tpl-contact-details-grid">
              <div
                className={`tpl-contact-detail-item ${isEditing ? "editable-inline-block" : ""}`}
                onClick={isEditing ? () => onFocusField("contact", "edit-location") : undefined}
              >
                <span className="detail-icon">📍</span>
                <div>
                  <span className="detail-label">Physical Location</span>
                  <strong
                    contentEditable={isEditing}
                    suppressContentEditableWarning={true}
                    onBlur={(e) => onUpdateDataField("location", e.currentTarget.innerText.trim())}
                  >
                    {location}
                  </strong>
                </div>
                {isEditing && <span className="inline-pen-badge">✎</span>}
              </div>

              <div
                className={`tpl-contact-detail-item ${isEditing ? "editable-inline-block" : ""}`}
                onClick={isEditing ? () => onFocusField("contact", "edit-hours") : undefined}
              >
                <span className="detail-icon">🕒</span>
                <div>
                  <span className="detail-label">Operating Schedule</span>
                  <strong
                    contentEditable={isEditing}
                    suppressContentEditableWarning={true}
                    onBlur={(e) => onUpdateDataField("hours", e.currentTarget.innerText.trim())}
                  >
                    {hours}
                  </strong>
                </div>
                {isEditing && <span className="inline-pen-badge">✎</span>}
              </div>

              <div
                className={`tpl-contact-detail-item ${isEditing ? "editable-inline-block" : ""}`}
                onClick={isEditing ? () => onFocusField("contact", "edit-contact") : undefined}
              >
                <span className="detail-icon">📞</span>
                <div>
                  <span className="detail-label">Direct Contact</span>
                  <strong
                    contentEditable={isEditing}
                    suppressContentEditableWarning={true}
                    onBlur={(e) => onUpdateDataField("contact", e.currentTarget.innerText.trim())}
                  >
                    {contact || "Available during open hours"}
                  </strong>
                </div>
                {isEditing && <span className="inline-pen-badge">✎</span>}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="tpl-footer">
        <div className="tpl-footer-inner">
          <div className="footer-left">
            <strong className="footer-brand">{businessName}</strong>
            <p>&copy; 2026 {businessName}. All rights reserved.</p>
          </div>
          <div className="footer-right">
            <span className="powered-by-tag">
              <img src="/logo-mark.png" alt="MakeSite" className="powered-by-icon" />
              Powered by <strong>MakeSite AI</strong>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}

function escapeHtml(val) {
  if (val == null) return "";
  return String(val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export default WebsitePreview;