/**
 * Shops that are never auto-published: adult, gambling (Polish licence regime: only operators licensed by the Ministry of Finance, hidden by default), dating (age limits / licences / platform rules).
 * An editor can still publish them by hand in the admin after checking the rules.
 */
import { normalize } from './text';

// substring match on purpose: "Isexshop", "Sexicek", "LolipopCZ" have no word boundary before the keyword
const RE = /(erot|sex|porn|swing|kasyn|casino|poker|hazard|bukmach|zaklady|zakladow|betting|totalizator|lotto|lotter|sloty|slots|randki|randk|dating|flirt|vimax|erecta|erekc|potenc)/;

export function restrictedReason(name: string, domain: string, categories: string[] = []): string | null {
  const hay = normalize(`${name} ${domain} ${categories.join(' ')}`);
  const m = RE.exec(hay);
  if (!m) return null;
  return /kasyn|casino|poker|hazard|bukmach|zaklady|zakladow|betting|totalizator|lotto|lotter|slo/.test(m[1]!) ? 'hazard' : /randki|randk|dating|flirt/.test(m[1]!) ? 'randki' : 'treści dla dorosłych';
}
