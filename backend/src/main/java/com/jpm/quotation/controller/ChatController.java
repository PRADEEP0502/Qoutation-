package com.jpm.quotation.controller;

import com.jpm.quotation.service.ChatService;
import com.jpm.quotation.service.ChatService.Message;
import com.jpm.quotation.service.ChatService.Reply;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** The chat assistant. Any signed-in user may ask; it only reads data. */
@RestController
@RequestMapping("/api")
public class ChatController {
    public record ChatMessage(@Pattern(regexp = "user|assistant") String role, @Size(max = 4000) String text) {}
    public record ChatRequest(@NotEmpty @Size(max = 40) List<@Valid ChatMessage> messages) {}

    private final ChatService chat;

    public ChatController(ChatService chat) { this.chat = chat; }

    @PostMapping("/chat")
    public Reply ask(@Valid @RequestBody ChatRequest r) {
        return chat.ask(r.messages().stream().map(m -> new Message(m.role(), m.text())).toList());
    }
}
