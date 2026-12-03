package com.jpm.quotation.controller;

import com.jpm.quotation.repository.Repos.UserRepository;
import com.jpm.quotation.security.JwtService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    public record LoginRequest(@NotBlank String username, @NotBlank String password) {}

    private final AuthenticationManager authManager;
    private final JwtService jwt;
    private final UserRepository users;

    public AuthController(AuthenticationManager authManager, JwtService jwt, UserRepository users) {
        this.authManager = authManager; this.jwt = jwt; this.users = users;
    }

    @PostMapping("/login")
    public Map<String, Object> login(@Valid @RequestBody LoginRequest req) {
        Authentication a = authManager.authenticate(new UsernamePasswordAuthenticationToken(req.username(), req.password()));
        List<String> roles = a.getAuthorities().stream().map(GrantedAuthority::getAuthority).map(r -> r.substring(5)).toList();
        return Map.of("token", jwt.issue(a.getName(), roles), "username", a.getName(), "roles", roles);
    }

    /** Tokens are stateless; the client discards its token. Endpoint exists for a uniform API. */
    @PostMapping("/logout")
    public Map<String, String> logout() { return Map.of("status", "ok"); }

    @GetMapping("/me")
    public Map<String, Object> me(Authentication a) {
        var u = users.findByUsernameIgnoreCase(a.getName()).orElseThrow();
        return Map.of("username", u.getUsername(), "fullName", u.getFullName(),
                "roles", u.getRoles().stream().map(r -> r.getName()).toList());
    }
}
