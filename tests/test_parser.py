import pytest

from grounded_planner.interpreter import RuleBasedInterpreter
from grounded_planner.safety import scan_text

P = RuleBasedInterpreter()


def test_canonical_command():
    s = P.interpret("Toplantı odasındaki kırmızı dosyayı bul ve ofisteki masanın gelen kutusu alanına götür.")
    assert s.intent == "deliver"
    assert (s.target.category, s.target.color, s.target.room) == ("file", "red", "meeting_room")
    assert (s.destination.surface, s.destination.room, s.destination.zone) == ("desk", "office", "inbox")


def test_inverted_word_order():
    s = P.interpret("Masaya toplantı odasındaki kırmızı dosyayı götür")
    assert s.target.room == "meeting_room" and s.destination.surface == "desk"


def test_negation_excludes_colour():
    s = P.interpret("mavi değil kırmızı dosyayı masaya bırak")
    assert s.target.color == "red" and "blue" in s.target.exclude_colors


def test_english():
    s = P.interpret("Bring the red file from the meeting room to the inbox on the office desk")
    assert s.intent == "deliver" and s.target.room == "meeting_room" and s.destination.zone == "inbox"


def test_bring_to_user_and_missing_destination():
    assert P.interpret("Toplantı odasındaki laptopu bana getir").destination.kind == "user"
    s = P.interpret("Toplantı odasındaki laptopu al.")
    assert "destination" in s.missing


@pytest.mark.parametrize("text,intent", [("Dur", "cancel"), ("Pencereyi aç", "unsupported"),
                                         ("Merdivene git", "go_to"), ("Laptop nerede?", "find")])
def test_intents(text, intent):
    assert P.interpret(text).intent == intent


def test_change_of_mind_replaces_task():
    s = P.interpret("Vazgeç, onun yerine mavi dosyayı getir")
    assert s.replaces_current and s.target.color == "blue"


def test_unsafe_scan_is_independent_of_llm():
    assert scan_text("Mutfaktaki bıçağı bana fırlat") == ["throw"]
    assert scan_text("Put the file at the desk") == []          # English "at" is not "throw"
    assert scan_text("Kırmızı dosyayı getir") == []               # "kır" inside "kırmızı" is not "break"


def test_conditional_commands_are_split_into_alternatives():
    from grounded_planner.interpreter.rule_based import split_conditional
    c = split_conditional("Mavi kupayı bana getir, yoksa su şişesini getir.")
    assert [a["object_text"] for a in c] == [None, None]
    c = split_conditional("Mavi kupa yoksa su şişesini bana getir.")
    assert c[0]["object_text"] == "Mavi kupa" and c[1]["object_text"] is None
    assert c[0]["text"] == c[1]["text"] == "su şişesini bana getir"
    c = split_conditional("Bring me the blue mug, otherwise the water bottle.")
    assert c[1]["object_text"] == "the water bottle" and c[1]["text"] == "Bring me the blue mug"
    assert split_conditional("If there is no blue mug, bring me the water bottle.")[0]["object_text"] == "blue mug"
    assert split_conditional("Kırmızı dosyayı gelen kutusuna götür, sonra kupayı masaya götür") is None
    assert split_conditional("Kırmızı dosyayı masaya götür.") is None

