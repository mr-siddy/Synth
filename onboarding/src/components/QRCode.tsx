import { QRCodeSVG } from 'qrcode.react';

interface QRCodeDisplayProps {
  data: string;
}

export default function QRCodeDisplay({ data }: QRCodeDisplayProps) {
  return (
    <div className="qr-glow" style={{ display: 'inline-block', margin: '0 auto' }}>
      <QRCodeSVG
        value={data}
        size={260}
        bgColor="#12121a"
        fgColor="#f0f0f5"
        level="M"
      />
    </div>
  );
}
