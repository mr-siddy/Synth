import './Footer.css'

function DiamondIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    >
      <path d="M12 2 L22 12 L12 22 L2 12 Z" />
      <path d="M12 2 L17 12 L12 22" opacity="0.5" />
      <path d="M12 2 L7 12 L12 22" opacity="0.5" />
    </svg>
  )
}

function Footer() {
  return (
    <footer className="footer">
      <div className="footer__links">
        <a href="#about" className="footer__link">ABOUT</a>
        <a href="#features" className="footer__link">FEATURES</a>
        <a href="#case-studies" className="footer__link">CASE STUDIES</a>
        <a href="#contact" className="footer__link">CONTACT</a>
      </div>
      <div className="footer__copyright">
        <span>&copy; SYNTH 2026</span>
        <DiamondIcon />
      </div>
    </footer>
  )
}

export default Footer
