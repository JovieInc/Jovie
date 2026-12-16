#!/bin/bash

# Migration Guard for Jovie
# Enforces append-only, linear migration history for Drizzle migrations
# Usage: ./scripts/check-migrations.sh [base-branch]
# CI: ./scripts/check-migrations.sh --ci <base-sha> <checked-out-head-sha>

set -e

# Allow bypassing migration guard for schema consolidation
if [[ "${1:-}" != "--ci" && ( "$SKIP_MIGRATION_GUARD" = "true" || "$SKIP_MIGRATION_GUARD" = "1" ) ]]; then
    echo "ℹ️  Migration Guard: SKIP_MIGRATION_GUARD is set, bypassing checks"
    exit 0
fi

# Configuration
MIGRATIONS_DIR="drizzle/migrations"
ONLINE_INDEXES_DIR="drizzle/online-indexes"
BASE_BRANCH=${1:-"origin/main"}
EXACT_RANGE=false
BULK_LABEL_MARKER="schema:bulk"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Helper functions
log_error() {
    echo -e "${RED}❌ Migration Guard: $1${NC}" >&2
}

log_success() {
    echo -e "${GREEN}✅ Migration Guard: $1${NC}"
}

log_warning() {
    echo -e "${YELLOW}⚠️  Migration Guard: $1${NC}"
}

log_info() {
    echo "ℹ️  Migration Guard: $1"
}

# Check if we're in a git repository
if ! git rev-parse --git-dir > /dev/null 2>&1; then
    log_error "Not in a git repository"
    exit 1
fi

if [[ "$BASE_BRANCH" == "--ci" ]]; then
    EXACT_RANGE=true
    BASE_BRANCH="${2:-}"
    HEAD_SHA="${3:-}"
    for sha in "$BASE_BRANCH" "$HEAD_SHA"; do
        if ! [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || [[ "$(git cat-file -t "$sha")" != "commit" ]]; then
            log_error "CI migration range requires available exact commit SHAs (got '$sha')"
            exit 1
        fi
    done
    if [[ "$(git rev-parse HEAD)" != "$HEAD_SHA" ]]; then
        log_error "CI migration head '$HEAD_SHA' does not match checkout"
        exit 1
    fi
elif ! git rev-parse --verify "$BASE_BRANCH" > /dev/null 2>&1; then
    log_warning "Base branch '$BASE_BRANCH' not found. Using HEAD~1 as fallback."
    BASE_BRANCH="HEAD~1"
fi

# Check if migrations directory exists
if [[ "$EXACT_RANGE" == false && ! -d "$MIGRATIONS_DIR" ]]; then
    log_info "No migrations directory found at '$MIGRATIONS_DIR'. Skipping migration checks."
    exit 0
fi

log_info "Checking migrations against base: $BASE_BRANCH"

# Get list of changed files in migrations directory
if [[ "$EXACT_RANGE" == true ]]; then
    log_info "Checking exact head: $HEAD_SHA"
    if ! CHANGED_FILES=$(git diff --name-status --relative --no-ext-diff --no-renames "$BASE_BRANCH" "$HEAD_SHA" -- "$MIGRATIONS_DIR" "$ONLINE_INDEXES_DIR"); then
        log_error "Could not read exact CI migration diff"
        exit 1
    fi
elif git rev-parse -q --verify MERGE_HEAD > /dev/null 2>&1; then
    # A merge commit is being created: HEAD is still the pre-merge tip, so
    # BASE...HEAD replays this branch's own history (including renumbered
    # migrations). Diff the base against the staged merge result instead.
    STAGED_TREE=$(git write-tree)
    CHANGED_FILES=$(git diff --name-status --relative "$BASE_BRANCH" "$STAGED_TREE" -- "$MIGRATIONS_DIR" "$ONLINE_INDEXES_DIR" 2>/dev/null || echo "")
else
    CHANGED_FILES=$(git diff --name-status --relative "$BASE_BRANCH"...HEAD -- "$MIGRATIONS_DIR" "$ONLINE_INDEXES_DIR" 2>/dev/null || echo "")
fi

if [ -z "$CHANGED_FILES" ]; then
    log_success "No migration changes detected"
    exit 0
fi

echo "Changed files in migrations:"
echo "$CHANGED_FILES"
echo

# Initialize counters and arrays
DELETED_COUNT=0
MODIFIED_COUNT=0
ADDED_COUNT=0
DELETED_FILES=()
MODIFIED_FILES=()
ADDED_FILES=()

# Process each changed file
while IFS=$'\t' read -r status file; do
    # Skip if not a migration file
    if [[ ! "$file" =~ ^drizzle/migrations/.*\.(sql|ts)$ ]] && [[ ! "$file" =~ ^drizzle/online-indexes/.*\.json$ ]]; then
        continue
    fi
    
    # Skip meta files
    if [[ "$file" =~ ^drizzle/migrations/meta/ ]]; then
        continue
    fi
    
    case "$status" in
        D*)
            DELETED_COUNT=$((DELETED_COUNT + 1))
            DELETED_FILES+=("$file")
            ;;
        M*)
            MODIFIED_COUNT=$((MODIFIED_COUNT + 1))
            MODIFIED_FILES+=("$file")
            ;;
        A*)
            ADDED_COUNT=$((ADDED_COUNT + 1))
            ADDED_FILES+=("$file")
            ;;
    esac
done <<< "$CHANGED_FILES"

# Filter out migrations that already exist on the base branch.
# These may appear as added in the symmetric diff (BASE...HEAD),
# but they are not new migrations introduced by this branch.
if [[ "$EXACT_RANGE" == false && "$ADDED_COUNT" -gt 0 ]]; then
    FILTERED_ADDED_FILES=()
    FILTERED_ADDED_COUNT=0

    for file in "${ADDED_FILES[@]}"; do
        BASE_MATCHES=$(git ls-tree -r --name-only "$BASE_BRANCH" -- "$file" || echo "")

        if [ -n "$BASE_MATCHES" ]; then
            # File already exists on the base branch; treat as existing, not new
            continue
        fi

        FILTERED_ADDED_FILES+=("$file")
        FILTERED_ADDED_COUNT=$((FILTERED_ADDED_COUNT + 1))
    done

    ADDED_FILES=("${FILTERED_ADDED_FILES[@]}")
    ADDED_COUNT=$FILTERED_ADDED_COUNT
fi

# Check for violations
VIOLATIONS=0

# 1. Check for deleted migrations
if [ $DELETED_COUNT -gt 0 ]; then
    log_error "Found $DELETED_COUNT deleted migration file(s):"
    for file in "${DELETED_FILES[@]}"; do
        echo "  - $file"
    done
    echo
    echo "❌ VIOLATION: Deleting migration files breaks linear history."
    echo "   Instead: Create a new migration to undo changes if needed."
    echo
    VIOLATIONS=$((VIOLATIONS + 1))
fi

# 2. Check for modified migrations
if [ $MODIFIED_COUNT -gt 0 ]; then
    log_error "Found $MODIFIED_COUNT modified migration file(s):"
    for file in "${MODIFIED_FILES[@]}"; do
        echo "  - $file"
    done
    echo
    echo "❌ VIOLATION: Modifying existing migrations breaks linear history."
    echo "   Instead: Create a new migration to adjust the schema."
    echo
    VIOLATIONS=$((VIOLATIONS + 1))
fi

# 3. Check for too many new migrations (unless bulk label present)
if [ $ADDED_COUNT -gt 1 ]; then
    # Check if this is a PR context with bulk label
    HAS_BULK_LABEL=false
    
    # In GitHub Actions, check for label
    if [ -n "$GITHUB_EVENT_PATH" ] && [ -f "$GITHUB_EVENT_PATH" ]; then
        if command -v jq > /dev/null 2>&1; then
            LABELS=$(jq -r '.pull_request.labels[].name // empty' "$GITHUB_EVENT_PATH" 2>/dev/null || echo "")
            if echo "$LABELS" | grep -q "$BULK_LABEL_MARKER"; then
                HAS_BULK_LABEL=true
            fi

            if [ "$HAS_BULK_LABEL" = false ] &&
                [ -n "${GITHUB_REPOSITORY:-}" ] &&
                command -v gh > /dev/null 2>&1 &&
                [ -n "${GH_TOKEN:-${GITHUB_TOKEN:-}}" ]; then
                PR_NUMBER=$(jq -r '
                    if (.pull_request.number // null) != null then
                        (.pull_request.number | tostring)
                    else
                        try (
                            (.merge_group.head_ref // .merge_group.head_branch // .ref // env.GITHUB_REF_NAME // "")
                            | capture("pr-(?<number>[0-9]+)-").number
                        ) catch empty
                    end
                ' "$GITHUB_EVENT_PATH" 2>/dev/null || echo "")

                if [ -n "$PR_NUMBER" ]; then
                    LABELS=$(gh api "repos/$GITHUB_REPOSITORY/issues/$PR_NUMBER/labels" --jq '.[].name' 2>/dev/null || echo "")
                    if echo "$LABELS" | grep -q "$BULK_LABEL_MARKER"; then
                        HAS_BULK_LABEL=true
                    fi
                fi
            fi
        fi
    fi
    
    # In local development, check git branch name or commit message for bulk indicator
    if [ "$HAS_BULK_LABEL" = false ]; then
        BRANCH_NAME=$(git branch --show-current 2>/dev/null || echo "")
        COMMIT_MSG=$(git log -1 --pretty=%B 2>/dev/null || echo "")
        
        if [[ "$BRANCH_NAME" =~ schema.*bulk ]] || [[ "$COMMIT_MSG" =~ schema.*bulk ]]; then
            HAS_BULK_LABEL=true
        fi
    fi
    
    if [ "$HAS_BULK_LABEL" = false ]; then
        log_error "Found $ADDED_COUNT new migration files (max 1 allowed):"
        for file in "${ADDED_FILES[@]}"; do
            echo "  - $file"
        done
        echo
        echo "❌ VIOLATION: Multiple migrations per PR increase merge conflict risk."
        echo "   Solutions:"
        echo "   1. Split into separate PRs (recommended)"
        echo "   2. Add 'schema:bulk' label to PR"
        echo "   3. Use branch name containing 'schema-bulk'"
        echo
        VIOLATIONS=$((VIOLATIONS + 1))
    else
        log_warning "Multiple migrations detected but 'schema:bulk' label/marker found. Proceeding."
    fi
fi

# 4. Validate new migration timestamps
if [ $ADDED_COUNT -gt 0 ]; then
    log_info "Validating new migration timestamps..."
    
    # Get the latest existing migration number/timestamp
    LATEST_MIGRATION_NUMBER=""
    LATEST_TIMESTAMP=""
    if [[ "$EXACT_RANGE" == true || -d "$MIGRATIONS_DIR" ]]; then
        # Find all existing migration files (not the new ones being added)
        if [[ "$EXACT_RANGE" == true ]]; then
            if ! BASE_FILES=$(git ls-tree -r --name-only "$BASE_BRANCH" -- "$MIGRATIONS_DIR"); then
                log_error "Could not read CI migration baseline"
                exit 1
            fi
            EXISTING_MIGRATIONS=$(printf '%s\n' "$BASE_FILES" | grep -E '\.(sql|ts)$' | grep -v meta/ || echo "")
        else
            EXISTING_MIGRATIONS=$(git ls-tree -r --name-only "$BASE_BRANCH" -- "$MIGRATIONS_DIR" 2>/dev/null | grep -E '\.(sql|ts)$' | grep -v meta/ || echo "")
        fi
        
        if [ -n "$EXISTING_MIGRATIONS" ]; then
            # Extract numbers/timestamps and find the latest
            while read -r migration_file; do
                filename=$(basename "$migration_file")
                # Handle Drizzle Kit format (0000_name.sql)
                if [[ "$filename" =~ ^([0-9]{4})_ ]]; then
                    MIGRATION_NUM="${BASH_REMATCH[1]}"
                    if [ -z "$LATEST_MIGRATION_NUMBER" ] || [ "$MIGRATION_NUM" -gt "$LATEST_MIGRATION_NUMBER" ]; then
                        LATEST_MIGRATION_NUMBER="$MIGRATION_NUM"
                    fi
                # Handle timestamp format (YYYYMMDDHHMM_name.sql)
                elif [[ "$filename" =~ ^([0-9]{12})_ ]]; then
                    TIMESTAMP="${BASH_REMATCH[1]}"
                    if [ -z "$LATEST_TIMESTAMP" ] || [ "$TIMESTAMP" -gt "$LATEST_TIMESTAMP" ]; then
                        LATEST_TIMESTAMP="$TIMESTAMP"
                    fi
                fi
            done <<< "$EXISTING_MIGRATIONS"
        fi
    fi
    
    # Check each new migration
    for file in "${ADDED_FILES[@]}"; do
        filename=$(basename "$file")
        
        # Validate filename format - support both Drizzle Kit format and timestamp format
        if [[ ! "$filename" =~ ^[0-9]{4}_.+\.(sql|ts)$ ]] && [[ ! "$filename" =~ ^[0-9]{12}_.+\.(sql|ts|json)$ ]]; then
            log_error "Invalid migration filename format: $filename"
            echo "   Expected formats:"
            echo "   - Drizzle Kit: 0000_description.sql"
            echo "   - Timestamp: YYYYMMDDHHMM_description.sql"
            echo
            VIOLATIONS=$((VIOLATIONS + 1))
            continue
        fi
        
        # Validate ordering for different migration formats
        if [[ "$filename" =~ ^([0-9]{4})_ ]]; then
            # Drizzle Kit format (0000_name.sql)
            NEW_MIGRATION_NUMBER="${BASH_REMATCH[1]}"
            
            # Validate number is greater than latest existing Drizzle migration
            if [ -n "$LATEST_MIGRATION_NUMBER" ] && [ "$NEW_MIGRATION_NUMBER" -le "$LATEST_MIGRATION_NUMBER" ]; then
                log_error "Migration number conflict: $filename"
                echo "   New migration number: $NEW_MIGRATION_NUMBER"
                echo "   Latest existing: $LATEST_MIGRATION_NUMBER"
                echo "   New migrations must have numbers > existing ones"
                echo
                VIOLATIONS=$((VIOLATIONS + 1))
            fi
            
        elif [[ "$filename" =~ ^([0-9]{12})_ ]]; then
            # Timestamp format (YYYYMMDDHHMM_name.sql)
            NEW_TIMESTAMP="${BASH_REMATCH[1]}"
            
            # Validate timestamp is in the future relative to latest existing
            if [ -n "$LATEST_TIMESTAMP" ] && [ "$NEW_TIMESTAMP" -le "$LATEST_TIMESTAMP" ]; then
                log_error "Migration timestamp conflict: $filename"
                echo "   New timestamp: $NEW_TIMESTAMP"
                echo "   Latest existing: $LATEST_TIMESTAMP"
                echo "   New migrations must have timestamps > existing ones"
                echo
                VIOLATIONS=$((VIOLATIONS + 1))
            fi
            
            # Basic timestamp format validation (YYYYMMDDHHMM)
            YEAR=${NEW_TIMESTAMP:0:4}
            MONTH=${NEW_TIMESTAMP:4:2}
            DAY=${NEW_TIMESTAMP:6:2}
            HOUR=${NEW_TIMESTAMP:8:2}
            MINUTE=${NEW_TIMESTAMP:10:2}
            
            if [ "$YEAR" -lt 2024 ] || [ "$YEAR" -gt 2030 ] || 
               [ "$MONTH" -lt 1 ] || [ "$MONTH" -gt 12 ] ||
               [ "$DAY" -lt 1 ] || [ "$DAY" -gt 31 ] ||
               [ "$HOUR" -gt 23 ] || [ "$MINUTE" -gt 59 ]; then
                log_error "Invalid timestamp in filename: $filename"
                echo "   Timestamp $NEW_TIMESTAMP is not a valid YYYYMMDDHHMM format"
                echo
                VIOLATIONS=$((VIOLATIONS + 1))
            fi
        fi
    done
fi

# Summary
echo "════════════════════════════════════════════════════════════════════════"
echo "Migration Guard Summary:"
echo "  Deleted: $DELETED_COUNT files"
echo "  Modified: $MODIFIED_COUNT files" 
echo "  Added: $ADDED_COUNT files"
echo "  Violations: $VIOLATIONS"
echo "════════════════════════════════════════════════════════════════════════"

if [ $VIOLATIONS -gt 0 ]; then
    log_error "Migration guard failed with $VIOLATIONS violation(s)"
    echo
    echo "📖 Migration Policy Reminder:"
    echo "   • Migrations must be append-only and linear"
    echo "   • Never edit or delete existing migration files"
    echo "   • Create new migrations to fix schema issues"
    echo "   • Use 'schema:bulk' label for multiple migrations per PR"
    echo "   • Filename format: YYYYMMDDHHMM_description.sql"
    echo
    exit 1
else
    log_success "All migration checks passed!"
    exit 0
fi
