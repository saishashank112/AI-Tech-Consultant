"""Narrow routing for common, unqualified member-facing workflow questions."""

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Workflow:
    query: str
    articles: tuple[str, ...]


WORKFLOWS = {
    "registration": Workflow(
        "visitor join page public membership plan sign up form register create account",
        ("12000068749", "12000048891"),
    ),
    "self_service_listing": Workflow(
        "after signup members complete company organization listing profile contact details dashboard",
        ("12000090343", "12000086978"),
    ),
    "listing_visibility": Workflow(
        "membership plan search visibility searchable appear in search results permitted visitors on hold admin approval members not visible",
        ("12000049274", "12000010781"),
    ),
}

_PREFIX = r"(?:(?:how (?:can|do|does|should) )?(?:users|visitors|businesses|members|customers|i|we|a business|a user) )?"
_REG = r"(?:register|sign up|signup|create (?:an? |their )?(?:member )?accounts?|join)"
_LIST = r"(?:create|add|submit|set up|make) (?:and publish )?(?:(?:their|our|my) (?:own )?|an? )?(?:business |company )?(?:listings?|profiles?)"
_SITE = r"(?: on (?:a |my |the |our )?(?:brilliant directories )?(?:website|directory|site))?"
_CONNECT = (
    r" and (?:(?:how (?:can|do|does|should) )?(?:they|users|businesses|members|i|we) )?"
)


def exact_member_workflows(question: str) -> tuple[str, ...]:
    text = " ".join(question.casefold().split()).rstrip("?.!")
    if re.fullmatch(_PREFIX + _REG + _SITE + _CONNECT + _LIST + _SITE, text):
        return ("registration", "self_service_listing")
    if re.fullmatch(_PREFIX + _LIST + _SITE + _CONNECT + _REG + _SITE, text):
        return ("self_service_listing", "registration")
    if re.fullmatch(_PREFIX + _REG + _SITE, text):
        return ("registration",)
    if re.fullmatch(_PREFIX + _LIST + _SITE, text):
        return ("self_service_listing",)
    return ()


# Recognize member-facing goals without requiring the query to be a single template.
_REGISTRATION = re.compile(
    r"\b(?:register|registration|sign[ -]?up|join (?:a |the )?(?:directory|site|website)|"
    r"(?:get|open|create|set up) (?:an? |their |my |your )?(?:member )?account)\b"
)
_PROFILE = re.compile(
    r"\b(?:get listed|"
    r"(?:publish|post|share) (?:and publish )?(?:their |my |your |our )?(?:own )?(?:business|company|professional) (?:information|details|profiles?|listings?)|"
    r"(?:create|add|submit|complete|set up) (?:and publish )?(?:an? |their |my |our |your )?(?:own )?(?:business |company |member )?(?:profiles?|listings?))\b"
)
_VISIBILITY = re.compile(
    r"\b(?:get listed|become visible|search visibility|"
    r"(?:appear|show up|be found|visible|searchable) (?:in|on) (?:a |the |directory |site )*search(?: results)?|"
    r"(?:publish|make public) (?:their |my |your |our )?(?:business|company|professional) (?:information|details|profiles?|listings?)|"
    r"(?:customers|visitors|people|users) (?:can|could|will) find)\b"
)
_OTHER_PATH = re.compile(
    r"\b(?:csv|instant business data|import(?:s|ed|ing)?|bulk|claim(?:ing)? (?:a |an |existing )?listing|"
    r"using|via|without|guarantee|bypass|sso|retinal|biometric)\b"
)


def member_workflows(question: str) -> tuple[str, ...]:
    text = " ".join(question.casefold().split())
    if not _OTHER_PATH.search(text):
        topics = tuple(
            topic
            for topic, pattern in (
                ("registration", _REGISTRATION),
                ("self_service_listing", _PROFILE),
                ("listing_visibility", _VISIBILITY),
            )
            if pattern.search(text)
        )
        if topics:
            return topics
    return exact_member_workflows(question)


# Visibility and approval are separate conditions. Quote complete conditional
# statements rather than letting the model infer publication from a saved profile.
VISIBILITY_EVIDENCE = {
    "12000049274": re.compile(
        r"This setting determines whether these members are searchable .*? If YES, .*?\. If NO, .*?\."
    ),
    "12000010781": re.compile(
        r'On Hold, Requires Admin Approval" When this option is chosen, .*? manually approves them\.'
    ),
}


def requests_visibility_guarantee(question: str) -> bool:
    text = " ".join(question.casefold().split())
    return bool(
        re.search(
            r"\b(?:listing|profile|publication|publish|visible|visibility|searchable)\b",
            text,
        )
        and re.search(
            r"\b(?:guarantee|bypass|without (?:manual |admin )?approval)\b", text
        )
    )


@dataclass(frozen=True)
class ProcessStep:
    key: str
    label: str
    article: str
    query: str
    excerpt: re.Pattern[str]


MEMBER_PROCESS = (
    ProcessStep(
        "registration",
        "Account registration",
        "12000068749",
        "public join page main menu register account choose membership plan",
        re.compile(
            r"By default, all sites come with a default Join page .*? Main Menu link on the Homepage:"
        ),
    ),
    ProcessStep(
        "company_profile",
        "Company profile",
        "12000090343",
        "after signup complete profile choose Company Organization Type of Listing contact details",
        re.compile(
            r"After the signup process, members are redirected to complete their profile .*? Choose between Individual or Company/Organization\."
        ),
    ),
    ProcessStep(
        "business_information",
        "Business information",
        "12000090343",
        "member profile Contact Details email phone number company name short description location",
        re.compile(
            r"Phone Number : Enter phone number\. Enter Company Name .*? Short Description: Enter a short description that will display under the name on search results pages\."
        ),
    ),
    ProcessStep(
        "search_visibility",
        "Search visibility",
        "12000049274",
        "membership plan searchable appear in directory search results permitted visitors search visibility",
        VISIBILITY_EVIDENCE["12000049274"],
    ),
    ProcessStep(
        "administrator_approval",
        "Administrator approval",
        "12000010781",
        "after sign up account on hold requires administrator manual approval not visible until approves",
        VISIBILITY_EVIDENCE["12000010781"],
    ),
)

# Require a member lifecycle context and independent evidence of several steps.
# Individual keywords do not opt arbitrary questions into the complete guide.
_PROCESS_CUES = (
    re.compile(
        r"\b(?:sign[ -]?up|register|join (?:the platform|(?:a |the )?(?:site|directory))|(?:get|open|create|starting|set up) (?:an? |my |their |your )?(?:business directory |member )?account)\b"
    ),
    _PROFILE,
    re.compile(
        r"\b(?:upload|fill in|enter|complete|add|provide|submit|entering|adding) (?:my |their |your |the )?(?:business|company|contact|listing) (?:information|details)\b"
    ),
    re.compile(
        r"\b(?:appears? in search|in search results|publicly visible|go(?:es)? live|public listing|visible (?:to|in)|show up|find me|searchable)\b"
    ),
    re.compile(
        r"\b(?:approval|approve|approved|manual review|sign off|review it|reviews it|admin review)\b"
    ),
)


def complete_member_process(question: str) -> bool:
    text = " ".join(question.casefold().split())
    if re.search(
        r"\b(?:csv|import(?:s|ed|ing)?|bulk|bypass|retinal|sso|biometric|instant business data|blockchain|cryptocurrency)\b",
        text,
    ):
        return False
    registration, profile, information, visibility, approval = (
        bool(cue.search(text)) for cue in _PROCESS_CUES
    )
    return registration and profile and (information or (visibility and approval))
