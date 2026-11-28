type Props = {
  label?: string;
  ratio?: '3/2' | '2/3' | '1/1' | '4/5';
};

/** Empty frame standing in for a photo until real images exist. */
export default function PhotoPlaceholder({ label, ratio = '3/2' }: Props) {
  return (
    <div className="photo" style={{ aspectRatio: ratio }} aria-label={label ?? 'Empty photo slot'}>
      {label && <span className="photo-label">{label}</span>}
    </div>
  );
}
