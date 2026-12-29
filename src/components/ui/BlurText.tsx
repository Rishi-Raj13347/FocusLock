import { motion } from "motion/react";

interface BlurTextProps {
  text: string;
  className?: string;
}

/**
 * React Bits BlurText pattern — crisp soft-focus-to-sharp entrance,
 * tuned for calm 1-shot load without looping motion.
 */
export function BlurText({ text, className }: BlurTextProps) {
  return (
    <motion.h1
      initial={{ opacity: 0, filter: "blur(6px)", y: 6 }}
      animate={{ opacity: 1, filter: "blur(0px)", y: 0 }}
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {text}
    </motion.h1>
  );
}
