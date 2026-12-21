# Implementation Plan

## Overview

This implementation plan addresses seven critical user experience issues in the Knowly application:

1. Account Switching: System loses session when switching between accounts
2. Onboarding Flow: Existing accounts with completed onboarding are incorrectly redirected to onboarding flow
3. Smart Mode File Upload: Multiple files uploaded incrementally overwrite previous files instead of accumulating
4. Share Module URL: Desktop app share links break due to missing hardcoded base URL configuration
5. Dark Mode: Colors are broken and unreadable throughout the application when dark mode is enabled
6. Sign Out Navigation: System does not navigate to homepage when signing out
7. Back Button Navigation: Returns to fixed location instead of user's previous page

The implementation follows a systematic bugfix workflow:

1. Explore: Write tests BEFORE fix to understand the bug (Bug Condition)
2. Preserve: Write tests for non-buggy behavior (Preservation Requirements)
3. Implement: Apply the fix with understanding (Expected Behavior)
4. Validate: Verify fix works and doesn't break anything

## Task Dependency Graph

```mermaid
graph TD
    A[1. Write Bug Condition Exploration Test] --> B[2. Write Preservation Property Tests]
    B --> C[3. Implement Fixes]
    C --> D[3.1 Account Switching & Onboarding]
    C --> E[3.2 Smart Mode File Upload]
    C --> F[3.3 Share URL Configuration]
    C --> G[3.4 Dark Mode Fix]
    C --> H[3.5 Sign Out Navigation]
    C --> I[3.6 Back Button Navigation]
    D --> J[3.8 Verify Bug Condition Test Passes]
    E --> J
    F --> J
    G --> J
    H --> J
    I --> J
    J --> K[3.9 Verify Preservation Tests Pass]
    K --> L[4. Checkpoint: All Tests Pass]
```

```json
{
  "waves": [
    {
      "id": 1,
      "name": "Explore Phase",
      "tasks": ["1"],
      "description": "Write bug condition exploration tests to surface bugs"
    },
    {
      "id": 2,
      "name": "Preserve Phase",
      "tasks": ["2"],
      "description": "Write preservation property tests for non-buggy behavior"
    },
    {
      "id": 3,
      "name": "Implement Phase",
      "tasks": ["3"],
      "description": "Apply fixes for all seven bugs"
    },
    {
      "id": 4,
      "name": "Verify Bug Condition Fix",
      "tasks": ["3.8"],
      "description": "Verify bug condition exploration test now passes"
    },
    {
      "id": 5,
      "name": "Verify Preservation",
      "tasks": ["3.9"],
      "description": "Verify preservation tests still pass"
    },
    {
      "id": 6,
      "name": "Checkpoint",
      "tasks": ["4"],
      "description": "Ensure all tests pass"
    }
  ],
  "dependencies": {
    "1": ["2"],
    "2": ["3"],
    "3": ["3.8", "3.9"],
    "3.8": ["4"],
    "3.9": ["4"],
    "3.1": ["3"],
    "3.2": ["3"],
    "3.3": ["3"],
    "3.4": ["3"],
    "3.5": ["3"],
    "3.6": ["3"],
    "3.7": ["3"]
  }
}
```

## Tasks

### Property 1: Bug Condition Exploration Test

- [ ] 1. Write bug condition exploration test
  - **Property 1: Bug Condition** - Multi-Bug Exploration
  - **CRITICAL**: This test MUST FAIL on unfixed code - failure confirms the bugs exist
  - **DO NOT attempt to fix the test or the code when it fails**
  - **NOTE**: This test encodes the expected behavior - it will validate the fix when it passes after implementation
  - **GOAL**: Surface counterexamples that demonstrate the bugs exist
  - **Scoped PBT Approach**: For deterministic bugs, scope the property to concrete failing case(s) to ensure reproducibility
  - Test assertions should match the Expected Behavior Properties from design

  **Bug Condition Tests:**
  - Test 1.1: Account switching without session persistence (multi-user scenario)
    - Setup: Two registered users with different profile data
    - Action: Switch from User A to User B
    - Expected failure: Session lost, requires re-authentication
    - _Requirements: 1.1, 3.6_

  - Test 1.2: Sign in with completed onboarding redirects incorrectly
    - Setup: User with onboardingComplete=true in database
    - Action: User signs in
    - Expected failure: Redirects to /onboarding instead of /dashboard
    - _Requirements: 1.2, 2.2_

  - Test 1.3: Smart Mode file upload overwrites previous files
    - Setup: Existing file in Smart Mode sourceFiles array
    - Action: Upload new file incrementally
    - Expected failure: New file replaces existing file instead of accumulating
    - _Requirements: 1.3, 2.3, 3.2_

  - Test 1.4: Share URL uses localhost in desktop environment
    - Setup: Desktop environment (localhost:5173), sharing functionality
    - Action: Generate share link
    - Expected failure: URL contains localhost instead of hardcoded production URL
    - _Requirements: 1.4, 2.4_

  - Test 1.5: Dark mode causes unreadable colors
    - Setup: User enables dark mode in theme settings
    - Action: Observe application colors and contrast
    - Expected failure: Text unreadable, colors broken
    - _Requirements: 1.5, 2.5_

  - Test 1.6: Sign out does not navigate to homepage
    - Setup: User on any page (e.g., /dashboard, /settings, /account)
    - Action: Call signOut()
    - Expected failure: User remains on current page instead of navigation
    - _Requirements: 1.6, 2.6_

  - Test 1.7: Back to Knowly button returns to fixed location
    - Setup: User navigates dashboard → settings → account
    - Action: Click "Back to Knowly" from account page
    - Expected failure: Returns to fixed /dashboard instead of settings
    - _Requirements: 1.7, 2.7_

  **Preservation Tests:**
  - Test 1.8: New accounts show onboarding flow
    - Setup: New user with onboardingComplete=false
    - Action: User signs in for first time
    - Expected: Redirects to /onboarding (preserved behavior)
    - _Requirements: 3.1_

  - Test 1.9: File upload validation still works
    - Setup: User attempts to upload invalid file type
    - Action: Upload file
    - Expected: Validation rejects invalid file (preserved behavior)
    - _Requirements: 3.2_

  - Test 1.10: Web share functionality unchanged
    - Setup: Web environment (not desktop), sharing enabled
    - Action: Generate share link
    - Expected: Uses window.location.origin (preserved behavior)
    - _Requirements: 3.3_

  - Test 1.11: Session data cleared on sign out
    - Setup: User with active session and stored data
    - Action: Sign out
    - Expected: Session data cleared (preserved behavior)
    - _Requirements: 3.4_

  - Test 1.12: Navigation history maintained
    - Setup: User navigates through multiple pages
    - Action: Check history stack
    - Expected: History maintained for all routes (preserved behavior)
    - _Requirements: 3.5_

  Run test on UNFIXED code
  **EXPECTED OUTCOME**: Tests FAIL (this is correct - it proves the bugs exist)
  Document counterexamples found to understand root cause
  Mark task complete when test is written, run, and failure is documented
  _Requirements: All from bugfix.md sections_

### Property 2: Preservation Tests

- [ ] 2. Write preservation property tests (BEFORE implementing fix)
  - **Property 2: Preservation** - Regression Prevention Tests
  - **IMPORTANT**: Follow observation-first methodology
  - Observe behavior on UNFIXED code for non-buggy inputs
  - Write property-based tests capturing observed behavior patterns from Preservation Requirements
  - Property-based testing generates many test cases for stronger guarantees
  - Run tests on UNFIXED code
    **EXPECTED OUTCOME**: Tests PASS (this confirms baseline behavior to preserve)
    Mark task complete when tests are written, run, and passing on unfixed code
    _Requirements: All from Preservation Requirements in design.md_

  **Preservation Test Cases:**
  - Test 2.1: Account switching preserves account-specific data
    - For all valid user pairs (User A, User B)
    - When switching from A to B and back to A
    - Then User A's data should be restored completely
    - _Requirements: 3.6_

  - Test 2.2: Multiple accounts maintain separate profiles
    - For all combinations of user data
    - When multiple users are registered
    - Then each user's profile and settings should remain isolated
    - _Requirements: 3.7_

  - Test 2.3: File validation continues to work
    - For all file types (valid and invalid)
    - When uploading to Smart Mode
    - Then only valid files should be accepted
    - _Requirements: 3.2_

  - Test 2.4: Web share uses correct origin
    - For all web environments (non-localhost)
    - When sharing content
    - Then URL should use window.location.origin
    - _Requirements: 3.3_

  - Test 2.5: Session clearing works properly
    - For all signed-in users
    - After signOut() completes
    - Then all user-specific state should be cleared
    - _Requirements: 3.4_

  - Test 2.6: Navigation history works for all routes
    - For all valid navigation sequences
    - When user navigates between pages
    - Then history stack should be maintained
    - _Requirements: 3.5_

  - Test 2.7: Onboarding flow works for new users
    - For all new users (onboardingComplete=false)
    - When signing in for first time
    - Then redirect to /onboarding should occur
    - _Requirements: 3.1_

### Implementation Tasks

- [ ] 3. Fix for Multi-Bug Implementation

  - [ ] 3.1 Implement multi-user state persistence in cloud-sync.tsx
    - Add multi-user profile storage with user ID as key
    - Implement state snapshot mechanism for each user
    - Add activeUser tracking to persist current session context
    - Implement restore mechanism to load appropriate state for each user
    - _Bug_Condition: isAccountSwitchBugCondition(input) where session lost during account switching_
    - _Expected_Behavior: isAccountSwitchBugCondition(input) returns false after switch_
    - _Preservation: New accounts must still show onboarding flow, multiple accounts must maintain separate profiles_
    - _Requirements: 1.1, 2.1, 3.1, 3.6, 3.7_

  - [ ] 3.2 Implement onboarding state synchronization
    - Update database record when local onboardingComplete is set
    - Sync local state from database on sign-in
    - Add explicit check in authentication flow to read from database
    - Ensure navigation logic checks correct onboarding state
    - _Bug_Condition: isOnboardingBugCondition(input) where onboardingComplete=true but redirects to /onboarding_
    - _Expected_Behavior: onboardingComplete=true AND userSignedIn=true THEN redirectLocation="/dashboard"_
    - _Preservation: New accounts (onboardingComplete=false) must still show onboarding flow_
    - _Requirements: 1.2, 2.2, 3.1_

  - [ ] 3.3 Verify and fix Smart Mode file accumulation in useSmartMode.ts
    - Verify file array preservation in addFiles useCallback
    - Confirm existing implementation: `sourceFiles: [...prev.sourceFiles, ...entries]`
    - Add comprehensive test for incremental file uploads
    - Ensure state update spreads existing files when adding new ones
    - _Bug_Condition: isSmartModeFileBugCondition(input) where incremental upload overwrites previous files_
    - _Expected_Behavior: existingFiles.length >= 0 AND uploadMethod="incremental" THEN all files preserved_
    - _Preservation: File upload validation and processing must continue to work_
    - _Requirements: 1.3, 2.3, 3.2_

  - [ ] 3.4 Implement desktop environment detection and hardcoded URL in share-button.tsx
    - Add desktop environment detection (check window.navigator.userAgent or environment variable)
    - Implement hardcoded URL "https://sols-knowly.vercel.app/" for desktop environment
    - Fallback to window.location.origin for web environment
    - Update useMemo for shareUrl to use conditional logic
    - _Bug_Condition: isShareUrlBugCondition(input) where desktop environment uses localhost URL_
    - _Expected_Behavior: environment="desktop" THEN shareUrl uses hardcoded base URL_
    - _Preservation: Web environment must continue to use window.location.origin_
    - _Requirements: 1.4, 2.4, 3.3_

  - [ ] 3.5 Fix dark mode theme application and disable dark mode in theme-dom.ts
    - Verify CSS variable application for dark theme
    - Ensure theme classes are properly toggled on document root
    - Check styles.css for dark theme color definitions
    - Add configuration option to disable dark mode entirely
    - When disabled, force theme to "light" regardless of user preference
    - _Bug_Condition: isDarkModeBugCondition(input) where dark mode causes unreadable colors_
    - _Expected_Behavior: disableDarkMode=true THEN theme forced to "light" with readable colors_
    - _Preservation: Theme switching functionality must remain available_
    - _Requirements: 1.5, 2.5_

  - [ ] 3.6 Implement sign out navigation in auth.tsx
    - Add navigation call after signOut() completes
    - Navigate to homepage (/login or /dashboard)
    - Use navigate({ to: "/", replace: true }) after signOut completes
    - Ensure navigation tied to auth state changes
    - _Bug_Condition: isSignOutBugCondition(input) where signOut called but no navigation occurs_
    - _Expected_Behavior: signOutCalled=true THEN afterRoute="/dashboard" or "/login"_
    - _Preservation: signOut must continue to clear user session data_
    - _Requirements: 1.6, 2.6, 3.4_

  - [ ] 3.7 Implement history-based back button navigation in account.tsx
    - Replace fixed route `<Link to="/dashboard">` with router's back function
    - Use `go(-1)` to return to last page in history
    - Implement fallback to /dashboard if history is unavailable
    - Preserve navigation state for "Back to Knowly" functionality
    - _Bug_Condition: isBackButtonBugCondition(input) where back button returns to fixed location_
    - _Expected_Behavior: historyLength > 1 THEN back button returns to last page in history_
    - _Preservation: Navigation history must continue to work for all routes_
    - _Requirements: 1.7, 2.7, 3.5_

  - [ ] 3.8 Verify bug condition exploration test now passes
    - **Property 1: Expected Behavior** - Multi-Bug Fix Validation
    - **IMPORTANT**: Re-run the SAME test from task 1 - do NOT write a new test
    - The test from task 1 encodes the expected behavior
    - When this test passes, it confirms the expected behavior is satisfied
    - Run bug condition exploration test from step 1
      **EXPECTED OUTCOME**: Test PASSES (confirms bug is fixed)
      _Requirements: All from Bug Condition properties in design_

  - [ ] 3.9 Verify preservation tests still pass
    - **Property 2: Preservation** - Regression Prevention
    - **IMPORTANT**: Re-run the SAME tests from task 2 - do NOT write new tests
    - Run preservation property tests from step 2
      **EXPECTED OUTCOME**: Tests PASS (confirms no regressions)
      Confirm all tests still pass after fix (no regressions)
      _Requirements: All from Preservation Requirements in design_

### Checkpoint

- [ ] 4. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

This implementation follows the exploratory bugfix workflow pattern:

1. Explore phase: Write tests BEFORE fix to understand the bugs and surface counterexamples
2. Preserve phase: Write tests capturing existing correct behavior for non-buggy inputs
3. Implement phase: Apply fixes based on understanding from exploration
4. Validate phase: Verify all tests pass including exploration, preservation, and implementation

The property-based testing format (**Property 1: Bug Condition**, **Property 2: Preservation**) enables hover status tracking and ensures systematic validation of both bug fixing and regression prevention.
