// Public by design: with only this key every table returns 401. See docs/hq/RUNBOOKS/supabase.md.
window.HQ_CONFIG = {
  version: "0.3.0",
  url: "https://rdtvwvylmkxpdbbnsmuu.supabase.co",
  key: "sb_publishable_nGYMYwYdvDnSqsn7rO2nzw_r9ZH8vPY",
  // Web push VAPID public key, public by design (the private half is an edge function secret). D-064.
  vapidPublicKey: "BMGcGVuGWBwBBsNedYyhEkE3_yPFqVMaOLaMwLWJA9pAlj_A6WQOHnn1toxTYT-GlnR1Mx3T_iALgAti8IEd71A"
};
