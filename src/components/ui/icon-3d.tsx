import { motion } from "motion/react";
import { cn } from "@/lib/utils";

import lockImg from "@/assets/3dicons/lock.png";
import targetImg from "@/assets/3dicons/target.png";
import cameraImg from "@/assets/3dicons/camera.png";
import giftImg from "@/assets/3dicons/gift.png";
import settingImg from "@/assets/3dicons/setting.png";
import fireImg from "@/assets/3dicons/fire.png";
import trophyImg from "@/assets/3dicons/trophy.png";
import medalImg from "@/assets/3dicons/medal.png";
import flashImg from "@/assets/3dicons/flash.png";
import starImg from "@/assets/3dicons/star.png";
import teaCupImg from "@/assets/3dicons/tea-cup.png";
import cupImg from "@/assets/3dicons/cup.png";
import playImg from "@/assets/3dicons/play.png";
import computerImg from "@/assets/3dicons/computer.png";
import mobileImg from "@/assets/3dicons/mobile.png";
import bellImg from "@/assets/3dicons/bell.png";
import clockImg from "@/assets/3dicons/clock.png";
import rocketImg from "@/assets/3dicons/rocket.png";
import magicImg from "@/assets/3dicons/magic-trick.png";
import bulbImg from "@/assets/3dicons/bulb.png";
import shieldImg from "@/assets/3dicons/shield.png";
import headphoneImg from "@/assets/3dicons/headphone.png";
import plusImg from "@/assets/3dicons/plus.png";

export const ICON_3D_MAP = {
  lock: lockImg,
  target: targetImg,
  camera: cameraImg,
  gift: giftImg,
  setting: settingImg,
  fire: fireImg,
  trophy: trophyImg,
  medal: medalImg,
  flash: flashImg,
  star: starImg,
  teaCup: teaCupImg,
  cup: cupImg,
  play: playImg,
  computer: computerImg,
  mobile: mobileImg,
  bell: bellImg,
  clock: clockImg,
  rocket: rocketImg,
  magic: magicImg,
  bulb: bulbImg,
  shield: shieldImg,
  headphone: headphoneImg,
  cross: plusImg,
} as const;

export type Icon3DName = keyof typeof ICON_3D_MAP;

interface Icon3DProps {
  name: Icon3DName;
  size?: number;
  float?: boolean;
  className?: string;
  alt?: string;
}

/**
 * Tactile CC0 3D icon rendered from local bundled 3dicons.co PNG assets.
 * Calm at rest with subtle Watermelon UI-style hover/press micro-interaction.
 */
export function Icon3D({
  name,
  size = 32,
  float = false,
  className,
  alt,
}: Icon3DProps) {
  const baseRotate = name === "cross" ? 45 : 0;
  return (
    <motion.img
      src={ICON_3D_MAP[name]}
      alt={alt ?? ""}
      aria-hidden={alt ? undefined : true}
      width={size}
      height={size}
      draggable={false}
      initial={baseRotate ? { rotate: baseRotate } : undefined}
      animate={float ? { y: [0, -2.5, 0], rotate: baseRotate } : { rotate: baseRotate }}
      transition={
        float
          ? { duration: 5.5, repeat: Infinity, ease: "easeInOut" }
          : { type: "spring", stiffness: 420, damping: 22 }
      }
      whileHover={{ scale: 1.12, rotate: baseRotate - 4, y: -1.5 }}
      whileTap={{ scale: 0.94 }}
      style={{
        width: size,
        height: size,
        filter:
          name === "cross"
            ? "hue-rotate(-140deg) saturate(1.25) drop-shadow(0 5px 8px rgba(4,6,14,0.45))"
            : "drop-shadow(0 5px 8px rgba(4,6,14,0.45))",
      }}
      className={cn("select-none object-contain will-change-transform", className)}
    />
  );
}
