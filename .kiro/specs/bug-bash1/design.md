# Bugfix Requirements-First Design Document

## Overview

This bugfix addresses seven critical user experience issues in the Knowly application:

1. **Account Switching**: System loses session when switching between accounts, requiring re-authentication
2. **Onboarding Flow**: Existing accounts with completed onboarding are incorrectly redirected to onboarding flow
3. **Smart Mode File Upload**: Multiple files uploaded one at a time overwrite previous files instead of accumulating
4. **Share Module URL**: Desktop app share links break due to missing hardcoded base URL configuration
5. **Dark Mode**: Colors are broken and unreadable throughout the application when dark mode is enabled
6. **Sign Out Navigation**: System does not navigate to homepage when signing out
7. **Back to Knowly Button**: Returns to fixed location instead of user's previous page

This design formalizes the bug conditions, specifies expected behavior, hypothesizes root causes, and outlines implementation and testing strategies for each issue.

## Glossary

- **Bug_Condition (C)**: The condition that triggers each bug - account switching failures, onboarding misdirections, file overwrites, URL misconfiguration, theme rendering issues, navigation failures, and routing issues
- **Property (P)**: The desired correct behavior for each bug - proper session management, correct onboarding flow, file accumulation, working share URLs, proper theme rendering, correct sign-out navigation, and proper back-button routing
- **Preservation**: Existing functionality that must remain unchanged - account data preservation, file validation, sharing functionality, theme settings, navigation history
- **onboardingComplete**: Boolean flag in state and database indicating whether user has completed onboarding flow
- **activeUser**: Key used to track which user account is currently active for cloud sync operations
- **theme mode**: String value ("light" or "dark") determining which visual theme is applied
- **navigation state**: Router history stack used to track user's last page for back-button functionality
- **[functionName]**: The function in `[file path]` that [description of what it does]
- **[relevantState]**: The property/state that determines [relevant context]

## Bug Details

### Bug Condition

#### Bug 1: Account Switching Failure

When switching between accounts, the system loses the current session and requires re-authentication. This occurs because account switching is not properly implemented - there's no mechanism to persist and restore multiple user profiles, and session switching lacks proper state management.

**Formal Specification:**

```
FUNCTION isAccountSwitchBugCondition(input)
  INPUT: input of type {previousUserId: string, newUserId: string}
  OUTPUT: boolean

  RETURN previousUserId exists
         AND newUserId exists
         AND activeUser Key updated to newUserId
         AND Session IS NOT properly restored for newUserId
END FUNCTION
```

#### Bug 2: Onboarding Flow for Completed Accounts

When signing in with an account that has completed onboarding, the system redirects to onboarding flow instead of dashboard. This occurs because the onboardingComplete flag is not properly synchronized between local state and database, or the navigation logic doesn't check the correct state.

**Formal Specification:**

```
FUNCTION isOnboardingBugCondition(input)
  INPUT: input of type {userId: string, onboardingComplete: boolean, userSignedIn: boolean}
  OUTPUT: boolean

  RETURN userId exists
         AND onboardingComplete = true
         AND userSignedIn = true
         AND redirectLocation != "/dashboard"
END FUNCTION
```

#### Bug 3: Smart Mode File Overwrite

When uploading multiple files one at a time in Smart Mode, each new file overwrites previous files instead of accumulating. This occurs because the file array state is not properly maintained during incremental uploads.

**Formal Specification:**

```
FUNCTION isSmartModeFileBugCondition(input)
  INPUT: input of type {existingFiles: SmartModeSourceFile[], newFile: File, uploadMethod: string}
  OUTPUT: boolean

  RETURN existingFiles.length >= 0
         AND uploadMethod = "incremental"
         AND newFile added to system
         AND existingFiles ARE NOT preserved
END FUNCTION
```

#### Bug 4: Share Module URL Misconfiguration

When sharing content from desktop app (localhost), share links break because the base URL is not configured for desktop environments.

**Formal Specification:**

```
FUNCTION isShareUrlBugCondition(input)
  INPUT: input of type {origin: string, environment: string}
  OUTPUT: boolean

  RETURN origin includes "localhost" OR "127.0.0.1"
         AND environment = "desktop"
         AND shareUrl DOES NOT use hardcoded URL
END FUNCTION
```

#### Bug 5: Dark Mode Rendering Issues

When dark mode is enabled, colors are broken and unreadable throughout the application.

**Formal Specification:**

```
FUNCTION isDarkModeBugCondition(input)
  INPUT: input of type {themeMode: string, systemTheme: string, userSettings: Settings}
  OUTPUT: boolean

  RETURN themeMode = "dark"
         AND (colors unreadable OR contrast insufficient OR styling broken)
END FUNCTION
```

#### Bug 6: Sign Out Navigation Failure

When signing out, the system does not navigate to homepage.

**Formal Specification:**

```
FUNCTION isSignOutBugCondition(input)
  INPUT: input of type {beforeRoute: string, signOutCalled: boolean, afterRoute: string}
  OUTPUT: boolean

  RETURN signOutCalled = true
         AND afterRoute != "/" OR "/login" OR "/dashboard"
END FUNCTION
```

#### Bug 7: Back to Knowly Button Routing

When clicking "Back to Knowly" button, the system always returns to a fixed location instead of the user's previous page.

**Formal Specification:**

```
FUNCTION isBackButtonBugCondition(input)
  INPUT: input of type {historyLength: number, currentRoute: string, targetRoute: string}
  OUTPUT: boolean

  RETURN currentRoute != targetRoute
         AND historyLength > 1
         AND targetRoute IS NOT last page in history
END FUNCTION
```

### Examples

1. **Account Switching**: User switches from Account A to Account B, system logs out and requires re-authentication instead of loading Account B's state

2. **Onboarding Flow**: User with completed onboarding signs in, system redirects to /onboarding instead of /dashboard

3. **Smart Mode File Overwrite**: User uploads file1.pdf, then file2.pdf, system shows only file2.pdf instead of both files

4. **Share URL**: User in desktop app generates share link, link uses localhost:5173 instead of https://sols-knowly.vercel.app/

5. **Dark Mode**: User enables dark mode, text becomes nearly invisible due to white text on light gray background

6. **Sign Out**: User clicks sign out, system stays on current page instead of navigating to homepage

7. **Back Button**: User navigates dashboard → settings → account, clicks "Back to Knowly" from account page, returns to fixed location instead of settings

## Expected Behavior

### Preservation Requirements

**Unchanged Behaviors:**

- New accounts must still show onboarding flow (Bug 2)
- File upload in Smart Mode must continue to validate and process each file (Bug 3)
- Share functionality must continue to generate shareable links (Bug 4)
- Sign out must continue to clear user session data (Bug 6)
- Navigation history must continue to work for all routes (Bug 7)
- Account switching must preserve account-specific data and settings (Bug 1)
- Multiple accounts must continue to maintain separate user profiles (Bug 1)

**Scope:**
All inputs that do NOT involve the bug conditions should be completely unaffected by this fix. This includes:

- Normal account operations (create, update, delete)
- File upload validation and error handling
- Sharing functionality for web application
- Session management for non-buggy scenarios
- All navigation flows except the back-button fix

## Hypothesized Root Cause

Based on the bug description, the most likely issues are:

1. **Account Switching**: Missing multi-user state management
   - No mechanism to store and restore multiple user profiles
   - Session switching doesn't persist user-specific data
   - Cloud sync active user tracking doesn't properly handle account switching

2. **Onboarding Flow**: State synchronization issues
   - onboardingComplete flag not synchronized between database and local state
   - Navigation logic checks wrong state or uses stale data
   - Race condition between state hydration and navigation check

3. **Smart Mode File Overwrite**: Array state management issues
   - File upload handler replaces entire array instead of appending
   - State update doesn't spread existing files when adding new ones
   - Component re-initialization clears previous state

4. **Share URL Misconfiguration**: Missing environment-specific configuration
   - Share URL construction uses window.location.origin without override
   - No configuration for desktop environment base URL
   - Missing environment variable or hardcoded fallback

5. **Dark Mode Rendering**: Theme application issues
   - Theme variables not properly applied to CSS
   - Color tokens not properly mapped for dark mode
   - Stylesheet theme classes not properly toggled

6. **Sign Out Navigation**: Missing post-signout navigation
   - signOut() function doesn't include navigation call
   - No redirect after authentication state changes
   - Navigation not tied to auth state changes

7. **Back to Knowly Button**: Fixed routing instead of history-based routing
   - Button uses hard-coded route instead of router history
   - No navigation state tracking for previous page
   - Link targets fixed location instead of go(-1)

## Correctness Properties

Property 1: Bug Condition - Account Switching and Onboarding

_For any_ input where a user switches accounts or signs in with completed onboarding, the fixed system SHALL properly restore the target user's session without requiring re-authentication and shall skip onboarding for completed accounts.

**Validates: Requirements 1.1, 1.2, 2.1, 2.2**

Property 2: Bug Condition - File Upload Accumulation

_For any_ input where files are uploaded incrementally in Smart Mode, the fixed system SHALL accumulate all files without overwriting previous uploads.

**Validates: Requirements 1.3, 2.3**

Property 3: Bug Condition - Share URL Configuration

_For any_ input where content is shared from desktop environment, the fixed system SHALL use the hardcoded base URL "https://sols-knowly.vercel.app/" to generate working share links.

**Validates: Requirements 1.4, 2.4**

Property 4: Bug Condition - Dark Mode Rendering

_For any_ input where dark mode is enabled, the fixed system SHALL apply proper dark theme styling with readable colors and appropriate contrast.

**Validates: Requirements 1.5, 2.5**

Property 5: Bug Condition - Sign Out Navigation

_For any_ input where user signs out, the fixed system SHALL navigate user back to homepage (/login or /dashboard).

**Validates: Requirements 1.6, 2.6**

Property 6: Bug Condition - Back Button Navigation

_For any_ input where "Back to Knowly" button is clicked, the fixed system SHALL return to the last page the user was at using router history.

**Validates: Requirements 1.7, 2.7**

Property 7: Preservation - Account Switching

_For any_ input where account switching occurs, the fixed system SHALL preserve account-specific data and settings without loss.

**Validates: Requirements 3.6, 3.7**

Property 8: Preservation - File Upload Validation

_For any_ input where files are uploaded in Smart Mode, the fixed system SHALL continue to validate and process each file correctly.

**Validates: Requirements 3.2**

Property 9: Preservation - Share Functionality

_For any_ input where content is shared from web application, the fixed system SHALL continue to generate shareable links.

**Validates: Requirements 3.3**

Property 10: Preservation - Session Data Clearing

_For any_ input where user signs out, the fixed system SHALL continue to clear user session data properly.

**Validates: Requirements 3.4**

Property 11: Preservation - Navigation History

_For any_ input where navigation occurs between pages, the fixed system SHALL continue to maintain navigation history.

**Validates: Requirements 3.5**

## Fix Implementation

### Changes Required

Assuming our root cause analysis is correct:

**File**: `src/store/cloud-sync.tsx`

**Function**: CloudSyncProvider state management and activeUser tracking

**Specific Changes**:

1. **Multi-user state persistence**: Implement storage of multiple user profiles with proper state isolation
   - Store user state snapshots with user ID as key
   - Implement restore mechanism to load appropriate state for each user
   - Add active user tracking to persist current session context

2. **Onboarding state synchronization**: Ensure onboardingComplete flag is properly synchronized
   - Update database record when local onboardingComplete is set
   - Sync local state from database on sign-in
   - Add explicit check in authentication flow to read from database

**File**: `src/store/knowly.tsx`

**Function**: State management and persistence

**Specific Changes**:

1. **State isolation per user**: Implement user-specific state storage
   - Use user ID as part of storage key for user-specific data
   - Clear user-specific data on sign-out
   - Load user-specific data on sign-in

**File**: `src/hooks/useSmartMode.ts`

**Function**: addFiles useCallback

**Specific Changes**:

1. **File array preservation**: Ensure existing files are preserved during new upload
   - Current implementation uses spread operator: `sourceFiles: [...prev.sourceFiles, ...entries]`
   - Verify this is working correctly
   - Add test to confirm array accumulation

**File**: `src/components/share/share-button.tsx`

**Function**: shareUrl useMemo

**Specific Changes**:

1. **URL configuration**: Add desktop environment URL override
   - Check for desktop environment (check window.navigator.userAgent or environment variable)
   - Use hardcoded URL "https://sols-knowly.vercel.app/" for desktop environment
   - Fallback to window.location.origin for web environment

**File**: `src/lib/theme-dom.ts`

**Function**: applyThemeToRoot

**Specific Changes**:

1. **Theme application**: Fix dark mode rendering
   - Verify CSS variable application for dark theme
   - Ensure theme classes are properly toggled on document root
   - Check styles.css for dark theme color definitions

2. **Disable dark mode**: Add option to force light theme
   - Add configuration option to disable dark mode entirely
   - When disabled, force theme to "light" regardless of user preference

**File**: `src/store/auth.tsx`

**Function**: signOut

**Specific Changes**:

1. **Sign out navigation**: Add navigation after sign-out
   - Navigate to homepage (/login or /dashboard) after successful signOut
   - Use navigate({ to: "/", replace: true }) after signOut completes

**File**: `src/routes/account.tsx`

**Function**: Back to Knowly button Link component

**Specific Changes**:

1. **History-based navigation**: Use router history instead of fixed route
   - Replace `<Link to="/dashboard">` with router's back function
   - Use `go(-1)` or `location.state` to track previous page
   - Implement fallback to /dashboard if history is unavailable

## Testing Strategy

### Validation Approach

The testing strategy follows a two-phase approach: first, surface counterexamples that demonstrate the bug on unfixed code, then verify the fix works correctly and preserves existing behavior.

### Exploratory Bug Condition Checking

**Goal**: Surface counterexamples that demonstrate the bug BEFORE implementing the fix. Confirm or refute the root cause analysis. If we refute, we will need to re-hypothesize.

**Test Plan**: Write tests that simulate the bug conditions and assert that the correct behavior occurs. Run these tests on the UNFIXED code to observe failures and understand the root cause.

**Test Cases**:

1. **Account Switching Test**: Simulate switching between accounts and verify session persists without re-authentication (will fail on unfixed code)
2. **Onboarding Check Test**: Sign in with completed onboarding and verify navigation goes to dashboard (will fail on unfixed code)
3. **File Accumulation Test**: Upload multiple files incrementally and verify all files persist (will fail on unfixed code)
4. **Share URL Test**: Generate share link in desktop environment and verify URL uses hardcoded base URL (will fail on unfixed code)
5. **Dark Mode Test**: Enable dark mode and verify colors are readable (will fail on unfixed code)
6. **Sign Out Navigation Test**: Sign out and verify navigation to homepage (will fail on unfixed code)
7. **Back Button Test**: Navigate through multiple pages and verify back button returns to last page (will fail on unfixed code)

**Expected Counterexamples**:

- Session lost during account switching
- Onboarding shown despite completion
- Files overwritten during incremental upload
- localhost URLs in desktop share links
- Unreadable text in dark mode
- Navigation stays on page after sign out
- Back button goes to fixed location

### Fix Checking

**Goal**: Verify that for all inputs where the bug condition holds, the fixed function produces the expected behavior.

**Pseudocode**:

```
FOR ALL input WHERE isBugCondition(input) DO
  result := fixedFunction(input)
  ASSERT expectedBehavior(result)
END FOR
```

### Preservation Checking

**Goal**: Verify that for all inputs where the bug condition does NOT hold, the fixed function produces the same result as the original function.

**Pseudocode**:

```
FOR ALL input WHERE NOT isBugCondition(input) DO
  ASSERT originalFunction(input) = fixedFunction(input)
END FOR
```

**Testing Approach**: Property-based testing is recommended for preservation checking because:

- It generates many test cases automatically across the input domain
- It catches edge cases that manual unit tests might miss
- It provides strong guarantees that behavior is unchanged for all non-buggy inputs

**Test Plan**: Observe behavior on UNFIXED code first for normal operations, then write property-based tests capturing that behavior.

**Test Cases**:

1. **Normal Account Operations**: Verify creating, updating, deleting accounts works normally
2. **File Validation**: Verify file upload validation and error handling unchanged
3. **Share Generation**: Verify web share link generation unchanged
4. **Session Management**: Verify normal session management unchanged
5. **Navigation History**: Verify all navigation flows work normally

### Unit Tests

- Test account switching preserves session data
- Test onboardingComplete flag synchronization
- Test Smart Mode file accumulation
- Test share URL construction for desktop environment
- Test dark mode theme application
- Test sign out navigation
- Test router history-based navigation

### Property-Based Tests

- Generate random user profiles and verify account switching works
- Generate random file sequences and verify accumulation
- Generate random navigation sequences and verify back button
- Generate random theme configurations and verify rendering
- Generate random sign-in/sign-out sequences and verify state isolation

### Integration Tests

- Test full account switching flow with cloud sync
- Test complete onboarding flow followed by sign-in
- Test Smart Mode file upload with validation
- Test desktop sharing functionality
- Test theme switching with proper rendering
- Test complete sign-out flow with navigation
- Test back-button navigation through multiple pages
