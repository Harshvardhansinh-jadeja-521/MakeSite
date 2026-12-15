import "./HeroDemo.css";

// Decorative loop: a description is typed, then a site assembles itself and
// re-skins through a few designs. Pure CSS, hidden from assistive tech.
export default function HeroDemo() {
  return (
    <div className="hd" aria-hidden="true">
      <div className="hd-prompt">
        <span className="hd-prompt-dot" />
        <span className="hd-type">Sharma Hardware, Pune. Paints &amp; tools.</span>
        <span className="hd-send" />
      </div>

      <div className="hd-window">
        <div className="hd-chrome">
          <i /><i /><i />
          <span className="hd-url">sharmahardware.site</span>
        </div>
        <div className="hd-page">
          <div className="hd-nav b1">
            <span className="hd-logo" />
            <span className="hd-links"><i /><i /><i /></span>
          </div>
          <div className="hd-hero b2">
            <span className="hd-pill" />
            <span className="hd-h1" />
            <span className="hd-h1 short" />
            <span className="hd-p" />
            <span className="hd-btn" />
          </div>
          <div className="hd-cards">
            <span className="hd-card b3" />
            <span className="hd-card b4" />
            <span className="hd-card b5" />
          </div>
        </div>
        <div className="hd-badge">
          <span className="hd-check">✓</span> Site ready
        </div>
      </div>
    </div>
  );
}
