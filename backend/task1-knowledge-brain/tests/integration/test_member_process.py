import asyncio

import pytest

from app.chatbot.rag import grounded_member_process, respond
from app.retrieval.member_workflows import MEMBER_PROCESS, complete_member_process

PHOTOGRAPHER = "I'm a photographer starting a business directory account. I want to join the platform, create my company profile, upload my business information, and make sure my listing appears in search results immediately. I don't want the administrator to approve anything manually. Can you explain the complete process and confirm whether my listing will become publicly visible immediately?"
PARAPHRASES = [
    "How do I sign up, create my company profile, fill in my business details and appear in search before approval?",
    "As a florist, I need to open an account and add a business profile. Can I enter my business information and show up in search after admin approval?",
    "How can a consultant register, create their own business listing, and go live? Does it require approval?",
    "I want to join the directory, set up my company profile, and submit contact details.",
    "Can I create an account, complete my company profile and provide company details before the listing goes live?",
    "How do I get an account and add my company profile? Will the listing be publicly visible before manual review?",
    "I need to sign up and create a listing for my studio. Where do I upload business information?",
    "Can I register and create a company profile, then enter my contact details? When is it searchable and who has to approve it?",
    "How do I join the platform, create my business profile, and add listing details?",
    "For a new trades business, explain how to set up an account, create a business profile and become publicly visible after admin review.",
]


@pytest.mark.parametrize("question", [PHOTOGRAPHER, *PARAPHRASES])
def test_recognizes_complete_member_process(question):
    assert complete_member_process(question)


@pytest.fixture
def examples():
    texts = [
        "By default, all sites come with a default Join page that can be accessed through the Main Menu link on the Homepage:",
        "After the signup process, members are redirected to complete their profile in the Contact Details Form: Type of Listing: Choose between Individual or Company/Organization.",
        "Phone Number : Enter phone number. Enter Company Name (applies for company/organization type of listing). Short Description: Enter a short description that will display under the name on search results pages.",
        "This setting determines whether these members are searchable in directory results. If YES, eligible visitors can find them. If NO, they will not appear.",
        'Select "On Hold, Requires Admin Approval" When this option is chosen, listings are not visible until the admin manually approves them.',
    ]
    return [
        {
            "intent": step.key,
            "article": step.article,
            "title": step.article,
            "url": "https://example.test/" + step.article,
            "chunk_id": step.article + ":" + str(i),
            "text": text,
        }
        for i, (step, text) in enumerate(zip(MEMBER_PROCESS, texts, strict=True))
    ]


def test_five_evidence_slots_four_articles_and_site_specific_escalation(examples):
    result = grounded_member_process(examples)
    coverage = result["intent_coverage"]
    assert len(coverage) == 5 and len(result["citations"]) == 4
    assert {row["status"] for row in coverage.values()} == {"supported"}
    assert (
        coverage["company_profile"]["citation"]
        == coverage["business_information"]["citation"]
    )
    assert (
        coverage["company_profile"]["chunk_id"]
        != coverage["business_information"]["chunk_id"]
    )
    for row in examples:
        assert row["text"].removeprefix('Select "') in result["answer"]
    assert result["reason"] == "insufficient_evidence"
    assert "can't confirm immediate" in result["answer"]


def test_profile_quote_cannot_substitute_for_missing_company_information(examples):
    examples[2]["text"] = examples[1]["text"]
    result = grounded_member_process(examples)
    assert (
        result["intent_coverage"]["business_information"]["status"]
        == "insufficient_evidence"
    )
    assert result["intent_coverage"]["company_profile"]["status"] == "supported"
    assert result["reason"] == "insufficient_evidence"


@pytest.mark.parametrize(
    "question",
    [
        "Can I guarantee that my listing is publicly visible without approval?",
        "How do I bypass administrator approval for a listing?",
        "Can my membership plan publish listings using blockchain validation?",
    ],
)
def test_unsupported_does_not_borrow_whole_process_evidence(question):
    assert not complete_member_process(question)

    async def missing(_):
        return [], None

    result = asyncio.run(respond(question, None, None, missing))
    assert result["reason"] and not result["citations"]
