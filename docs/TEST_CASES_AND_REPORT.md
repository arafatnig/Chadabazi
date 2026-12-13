# Manual Test Cases & Execution Report

| ID | Scenario | Expected Result | Status |
| :--- | :--- | :--- | :---: |
| **TC-01** | Valid registration | Account created; user sees only a pseudonymous ID | [ ] |
| **TC-02** | Disposable email | Registration refused immediately | [ ] |
| **TC-03** | Wrong OTP repeatedly | Temporary lock after 5 wrong attempts | [ ] |
| **TC-04** | Location selection | Dhaka city switches to Thana -> Ward -> Area | [ ] |
| **TC-05** | Metadata stripping | Stored image has zero GPS/device EXIF + valid SHA-256 | [ ] |
| **TC-06** | Submission limit | 4th report within 24h refused by DB trigger | [ ] |
| **TC-07** | Identity protection | Staff denied access to `identity_hashes` via RLS | [ ] |
| **TC-08** | Rejection reason | Blank rejection blocked; category + reason required | [ ] |
| **TC-09** | Urgency order | Fast-track first, then Critical -> High -> Medium -> Low | [ ] |
| **TC-10** | Rejected case view | Victim sees Rejected status, reason, and one-time Appeal | [ ] |
| **TC-11** | Police update | Victim sees new stage, days since filing, expected days | [ ] |
| **TC-12** | Strike policy | 3rd suspected_false strike flags user for Admin block | [ ] |
