import { customAlphabet } from "nanoid";
const alpha = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 16);
export const newId = (prefix: string) => `${prefix}_${alpha()}`;
export const newPublicKey = () => `pk_${customAlphabet("0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", 24)()}`;
