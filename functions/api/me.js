import { json } from '../../lib/core.js';
export const onRequestGet = ({ data }) => json({ email: data.email, dev: data.dev });
