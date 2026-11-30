// Compile-time release flags: no arbitrary URL and no secret.
const loopback = import.meta.env.VITE_MU3_LOCAL_REHEARSAL === "true" &&
  import.meta.env.VITE_SUPABASE_URL === "http://127.0.0.1:54321";
export const hostedFamilyRelease = import.meta.env.VITE_FAMILY_RELEASE_ENABLED === "true" &&
  import.meta.env.VITE_SUPABASE_URL === "https://gylultvdyakhgjtyatbz.supabase.co";
export const familyReleaseMode = hostedFamilyRelease || (loopback && import.meta.env.VITE_MU6_RELEASE_REHEARSAL === "true");
export const localSharingEnabled = loopback || hostedFamilyRelease;
export const projectedReaderEnabled = familyReleaseMode || (loopback && import.meta.env.VITE_MU5_PROJECTED_READER === "true");
export const localEnrollmentEnabled = familyReleaseMode || (projectedReaderEnabled && loopback && import.meta.env.VITE_MU6_ENROLLMENT_REHEARSAL === "true");
// Only fixed, explicitly permitted project origins. Never route to a user-provided URL.
export const familyRestEndpoint = hostedFamilyRelease
  ? "https://gylultvdyakhgjtyatbz.supabase.co/rest/v1/" : "http://127.0.0.1:54321/rest/v1/";
